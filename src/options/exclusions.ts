import {
  clearContainerExclusions,
  containerExclusionsChanged,
  containerNumber,
  getContainerExclusions,
  removeContainerExclusion,
  sortContainers,
} from "../lib/container-exclusions.ts";
import { displayPattern, type Exclusion, ExclusionKind, parseExclusion, SortDirection, sortExclusions } from "../lib/exclusions.ts";
import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import { createSerialTaskQueue } from "../lib/serial-task-queue.ts";
import { getSettings, SettingKey, saveSettings } from "../lib/settings.ts";
import { settingsChanged } from "../lib/settings-storage.ts";
import { shortenMiddle } from "../lib/shorten.ts";
import { byId, errorMessage, select, showError } from "../ui/dom.ts";
import type { Translate } from "../ui/i18n.ts";
import type { ExclusionsDeps } from "./deps.ts";
import { ElementId, RowClass, VISUALLY_HIDDEN_CLASS } from "./elements.ts";
import { renderTabAccess, TABS_PERMISSION } from "./tab-access.ts";

/** Longest pattern shown in full; about what fits the table's first text column, see options.css. */
const PATTERN_MAX_LENGTH = 56;

/**
 * Shows a pattern on one line, as `display`. A long one loses its middle, so
 * its start and end stay readable; the full pattern is in the tooltip and for
 * screen readers. Returns whether it was shortened.
 */
function showPattern(element: HTMLElement, display: string): boolean {
  const short = shortenMiddle(display, PATTERN_MAX_LENGTH);
  if (short === display) {
    element.textContent = display;
    element.removeAttribute("title");
    return false;
  }
  const visible = document.createElement("span");
  visible.textContent = short;
  visible.setAttribute("aria-hidden", "true");
  const full = document.createElement("span");
  full.textContent = display;
  full.className = VISUALLY_HIDDEN_CLASS;
  element.replaceChildren(visible, full);
  element.title = display;
  return true;
}

/**
 * Makes an internationalised domain a button that switches it between Unicode
 * and its stored ASCII form. Only the row changes, so it keeps its place and
 * focus; `asciiShown` remembers the choice across re-renders.
 */
function showIdnToggle(cell: HTMLElement, pattern: string, display: string, asciiShown: Set<string>, t: Translate): void {
  const toggle = select<HTMLButtonElement>(cell, `.${RowClass.PatternToggle}`);
  const render = () => {
    const ascii = asciiShown.has(pattern);
    const shown = ascii ? pattern : display;
    const hint = t(ascii ? MessageId.ExclusionShowUnicode : MessageId.ExclusionShowAscii);
    toggle.title = showPattern(toggle, shown) ? `${shown}\n${hint}` : hint;
    toggle.setAttribute("aria-pressed", String(ascii));
  };
  toggle.addEventListener("click", () => {
    if (!asciiShown.delete(pattern)) asciiShown.add(pattern);
    render();
  });
  render();
  toggle.hidden = false;
  cell.replaceChildren(toggle);
}

/**
 * Shows a check for a plain ASCII domain, or an info icon for an
 * internationalised one, whose tooltip gives the stored ASCII form: that tells
 * apart look-alike letters from different scripts.
 */
function showDomainNote(row: ParentNode, pattern: string, display: string, t: Translate): void {
  if (display === pattern) {
    select<HTMLElement>(row, `.${RowClass.AsciiNote}`).hidden = false;
    return;
  }
  const idnNote = select<HTMLElement>(row, `.${RowClass.IdnNote}`);
  const note = t(MessageId.ExclusionIdnNote, pattern);
  idnNote.setAttribute("aria-label", note);
  idnNote.title = note;
  idnNote.hidden = false;
}

/** Fills a container row: the container's number, with its id on the icon. */
function showContainerRow(row: ParentNode, id: string, t: Translate): string {
  const label = t(MessageId.ContainerLabel, containerNumber(id));
  const note = select<HTMLElement>(row, `.${RowClass.ContainerNote}`);
  note.setAttribute("aria-label", t(MessageId.ContainerNote, id));
  note.title = note.getAttribute("aria-label") ?? "";
  showPattern(select<HTMLElement>(row, `.${RowClass.Pattern}`), label);
  return label;
}

/** Names a row's remove button after what it removes, and runs `onRemove` on click. */
function bindRemove(row: ParentNode, label: string, t: Translate, onRemove: () => void): void {
  const remove = select<HTMLButtonElement>(row, `.${RowClass.Remove}`);
  remove.setAttribute("aria-label", t(MessageId.ExclusionRemoveLabel, label));
  remove.title = remove.getAttribute("aria-label") ?? "";
  remove.addEventListener("click", onRemove);
}

/**
 * The exceptions table and its controls, with their own sort order and edit queue. Websites come first, then
 * containers, which are added from the tab menu only, see container-exclusions.ts.
 */
export function initExclusions(deps: ExclusionsDeps): Promise<void> {
  const { settings: storage, t } = deps;
  /** Order of the exceptions table, toggled by its column header; A to Z when the page opens. */
  let exclusionSort: SortDirection = SortDirection.Ascending;
  // Edits run one at a time, so two quick clicks cannot both start from the same
  // list and the second write cannot bring back what the first removed.
  const enqueueEdit = createSerialTaskQueue();
  /** Internationalised domains the user switched to their ASCII form, by stored pattern. */
  const asciiShown = new Set<string>();

  /** Runs a change to the lists, then shows the result. */
  const edit = (change: () => Promise<void>): Promise<void> =>
    enqueueEdit(async () => {
      await change();
      await renderExclusions();
    });

  const editExclusions = (change: (current: Exclusion[]) => Exclusion[]): Promise<void> =>
    edit(async () => {
      const current = (await getSettings(storage)).autoMuteExclusions;
      const next = change(current);
      if (next !== current) {
        await saveSettings(storage, { autoMuteExclusions: next });
      }
    });

  const showSaveError = (e: unknown) => showError(byId<HTMLElement>(ElementId.ExclusionError), t(MessageId.SaveFailed, errorMessage(e)));

  const renderExclusions = async (): Promise<void> => {
    const [settings, containers] = await Promise.all([getSettings(storage), getContainerExclusions(deps.local)]);
    const exclusions = settings.autoMuteExclusions;
    const list = byId<HTMLTableSectionElement>(ElementId.ExclusionList);
    const template = byId<HTMLTemplateElement>(ElementId.ExclusionRow);
    const containerTemplate = byId<HTMLTemplateElement>(ElementId.ContainerRow);

    byId(ElementId.ExclusionSortHeader).setAttribute("aria-sort", exclusionSort);
    list.replaceChildren();
    for (const shown of asciiShown) {
      if (!exclusions.some((e) => e.pattern === shown)) asciiShown.delete(shown);
    }
    for (const exclusion of sortExclusions(exclusions, exclusionSort)) {
      const { pattern } = exclusion;
      const row = template.content.cloneNode(true) as DocumentFragment;
      // A domain typed in its ASCII form is shown as typed, like any other ASCII domain.
      const display = displayPattern(exclusion);
      showDomainNote(row, pattern, display, t);
      const cell = select<HTMLElement>(row, `.${RowClass.Pattern}`);
      if (display === pattern) {
        showPattern(cell, display);
      } else {
        showIdnToggle(cell, pattern, display, asciiShown, t);
      }
      bindRemove(row, display, t, () => {
        editExclusions((current) => current.filter((e) => e.pattern !== pattern)).catch(showSaveError);
      });
      list.append(row);
    }
    for (const id of sortContainers(containers, exclusionSort)) {
      const row = containerTemplate.content.cloneNode(true) as DocumentFragment;
      const label = showContainerRow(row, id, t);
      bindRemove(row, label, t, () => {
        edit(() => removeContainerExclusion(deps.local, id)).catch(showSaveError);
      });
      list.append(row);
    }
    const empty = exclusions.length === 0 && containers.length === 0;
    byId(ElementId.ExclusionsEmpty).hidden = !empty;
    byId(ElementId.ExclusionsContainerIdNote).hidden = containers.length === 0;
    byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll).disabled = empty;
    // The list may have been emptied in another options page while this one was asking.
    if (empty) closeRemoveAll(false);

    await renderTabAccess(deps, settings);
  };

  const form = byId<HTMLFormElement>(ElementId.ExclusionForm);
  const input = byId<HTMLInputElement>(ElementId.ExclusionInput);
  const error = byId<HTMLElement>(ElementId.ExclusionError);
  const add = byId<HTMLButtonElement>(ElementId.ExclusionAdd);
  // Nothing to add from an empty field; a disabled submit button also stops Enter from submitting.
  const updateAdd = () => {
    add.disabled = input.value.trim() === "";
  };
  updateAdd();

  // Follow changes made in another options page.
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (settingsChanged(changes, areaName, [SettingKey.AutoMuteExclusions]) || containerExclusionsChanged(changes, areaName)) {
      renderExclusions().catch(logError(LogContext.RenderExclusions));
    } else if (settingsChanged(changes, areaName, [SettingKey.AutoMuteExclusionsLocalhost])) {
      renderTabAccess(deps).catch(logError(LogContext.RenderTabAccess));
    }
  });

  input.addEventListener("input", () => {
    error.hidden = true;
    updateAdd();
  });

  byId(ElementId.ExclusionClear).addEventListener("click", () => {
    input.value = "";
    error.hidden = true;
    updateAdd();
    input.focus();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = parseExclusion(input.value);
    if (result.kind === ExclusionKind.Invalid) {
      showError(error, t(result.messageId, result.args));
      return;
    }
    // The request must start before any await so it still counts as a user action.
    const permission = deps.permissions.request(TABS_PERMISSION);
    void (async () => {
      try {
        if (!(await permission)) {
          showError(error, t(MessageId.PermissionDenied));
          return;
        }
        const added: Exclusion = { pattern: result.pattern, form: result.form };
        // Adding a listed domain again keeps its place; the form typed last decides how it is shown.
        await editExclusions((current) => {
          const index = current.findIndex((e) => e.pattern === added.pattern);
          if (index === -1) return [...current, added];
          return current[index]?.form === added.form ? current : current.with(index, added);
        });
        input.value = "";
        error.hidden = true;
        updateAdd();
      } catch (e) {
        showError(error, t(MessageId.SaveFailed, errorMessage(e)));
      }
    })();
  });

  byId(ElementId.ExclusionSort).addEventListener("click", () => {
    exclusionSort = exclusionSort === SortDirection.Ascending ? SortDirection.Descending : SortDirection.Ascending;
    renderExclusions().catch(logError(LogContext.RenderExclusions));
  });

  initRemoveAll(
    () =>
      edit(async () => {
        await Promise.all([saveSettings(storage, { autoMuteExclusions: [] }), clearContainerExclusions(deps.local)]);
      }),
    input,
    error,
    t,
  );
  return renderExclusions();
}

/** Hides the "Remove all websites and containers?" question and shows its button again, focused if `focus`. */
function closeRemoveAll(focus: boolean): void {
  const confirm = byId(ElementId.ExclusionsRemoveAllConfirm);
  if (confirm.hidden) return;
  const removeAll = byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll);
  confirm.hidden = true;
  removeAll.hidden = false;
  if (focus) removeAll.focus();
}

/** "Remove all exceptions" asks first, in place: the list is saved at once and cannot be restored. */
function initRemoveAll(clearAll: () => Promise<void>, input: HTMLInputElement, error: HTMLElement, t: Translate): void {
  const removeAll = byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll);
  const confirm = byId(ElementId.ExclusionsRemoveAllConfirm);

  removeAll.addEventListener("click", () => {
    removeAll.hidden = true;
    confirm.hidden = false;
    // The harmless answer, so pressing Enter again does not clear the list.
    byId(ElementId.ExclusionsRemoveAllNo).focus();
  });
  byId(ElementId.ExclusionsRemoveAllNo).addEventListener("click", () => closeRemoveAll(true));
  confirm.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeRemoveAll(true);
    }
  });
  byId(ElementId.ExclusionsRemoveAllYes).addEventListener("click", () => {
    clearAll()
      .then(() => {
        error.hidden = true;
        closeRemoveAll(false);
        input.focus();
      })
      .catch((e: unknown) => showError(error, t(MessageId.SaveFailed, errorMessage(e))));
  });
}
