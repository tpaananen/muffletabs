import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CONTAINER_EXCLUSIONS_KEY } from "../../src/lib/container-exclusions.ts";
import type { Exclusion } from "../../src/lib/exclusions.ts";
import { MessageId } from "../../src/lib/messages.ts";
import { SettingKey } from "../../src/lib/settings.ts";
import { ElementId, RowClass, VISUALLY_HIDDEN_CLASS } from "../../src/options/elements.ts";
import { initExclusions } from "../../src/options/exclusions.ts";
import { ascii, fakeStorage, unicode } from "../fakes.ts";
import { byId, fakePermissions, fakeStorageEvents, fakeT, loadOptionsPage, type PageWindow, settle } from "../options-page.ts";

let window: PageWindow;

beforeEach(() => {
  window = loadOptionsPage();
});

async function start(stored: Exclusion[] = [], permissionOptions?: Parameters<typeof fakePermissions>[0], containers?: string[]) {
  const settings = fakeStorage({ autoMuteExclusions: stored });
  const local = fakeStorage(containers ? { [CONTAINER_EXCLUSIONS_KEY]: containers } : {});
  const permissions = fakePermissions(permissionOptions);
  const onStorageChanged = fakeStorageEvents();
  await initExclusions({ settings, local, permissions, onStorageChanged, t: fakeT });
  return { settings, local, permissions, onStorageChanged };
}

const shownPatterns = () => [...byId(ElementId.ExclusionList).querySelectorAll(`.${RowClass.Pattern}`)].map((cell) => cell.textContent);

const removeButtons = () => [...byId(ElementId.ExclusionList).querySelectorAll<HTMLButtonElement>(`.${RowClass.Remove}`)];

async function submit(value: string): Promise<void> {
  const input = byId<HTMLInputElement>(ElementId.ExclusionInput);
  input.value = value;
  input.dispatchEvent(new window.Event("input") as unknown as Event);
  byId(ElementId.ExclusionForm).dispatchEvent(new window.Event("submit", { cancelable: true }) as unknown as Event);
  await settle();
}

const click = async (element: HTMLElement) => {
  element.click();
  await settle();
};

describe("options page: exceptions", () => {
  it("lists the stored websites A to Z, each with a remove button named after it", async () => {
    await start(ascii("b.example", "a.example"));
    assert.deepEqual(shownPatterns(), ["a.example", "b.example"]);
    assert.deepEqual(
      removeButtons().map((button) => button.getAttribute("aria-label")),
      [`${MessageId.ExclusionRemoveLabel}(a.example)`, `${MessageId.ExclusionRemoveLabel}(b.example)`],
    );
    assert.equal(byId(ElementId.ExclusionsEmpty).hidden, true);
    assert.equal(byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll).disabled, false);
  });

  it("shows the empty note and disables Remove all without websites", async () => {
    await start();
    assert.deepEqual(shownPatterns(), []);
    assert.equal(byId(ElementId.ExclusionsEmpty).hidden, false);
    assert.equal(byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll).disabled, true);
  });

  it("shows an internationalised website in Unicode, with its stored form in a note", async () => {
    await start(unicode("xn--bcher-kva.example"));
    assert.deepEqual(shownPatterns(), ["bücher.example"]);
    const note = byId(ElementId.ExclusionList).querySelector<HTMLElement>(`.${RowClass.IdnNote}`);
    assert.equal(note?.hidden, false);
    assert.equal(note?.title, `${MessageId.ExclusionIdnNote}(xn--bcher-kva.example)`);
  });

  describe("internationalised domain toggle", () => {
    const toggles = () => [...byId(ElementId.ExclusionList).querySelectorAll<HTMLButtonElement>(`.${RowClass.PatternToggle}`)];
    const removeLabels = () => removeButtons().map((button) => button.getAttribute("aria-label"));

    it("is offered only for internationalised domains", async () => {
      await start(unicode("a.example", "xn--bcher-kva.example"));
      const [toggle, ...rest] = toggles();
      assert.equal(rest.length, 0);
      assert.equal(toggle?.hidden, false);
      assert.equal(toggle?.textContent, "bücher.example");
      assert.equal(toggle?.getAttribute("aria-pressed"), "false");
      assert.equal(toggle?.title, MessageId.ExclusionShowAscii);
    });

    it("switches between Unicode and the ASCII form on click", async () => {
      await start(unicode("xn--bcher-kva.example"));
      const [toggle] = toggles();
      assert.ok(toggle);
      await click(toggle);
      assert.deepEqual(shownPatterns(), ["xn--bcher-kva.example"]);
      assert.equal(toggle.getAttribute("aria-pressed"), "true");
      assert.equal(toggle.title, MessageId.ExclusionShowUnicode);
      await click(toggle);
      assert.deepEqual(shownPatterns(), ["bücher.example"]);
      assert.equal(toggle.getAttribute("aria-pressed"), "false");
    });

    it("puts the full name of a long domain in the toggle's tooltip, above the hint", async () => {
      const long = `bücher.${"a".repeat(60)}.example`;
      await start(unicode(`xn--bcher-kva.${"a".repeat(60)}.example`));
      assert.equal(toggles()[0]?.title, `${long}\n${MessageId.ExclusionShowAscii}`);
    });

    it("keeps each row in place, also after a re-render", async () => {
      await start(unicode("xn--bcher-kva.example", "c.example", "a.example"));
      const before = removeLabels();
      const [toggle] = toggles();
      assert.ok(toggle);
      await click(toggle);
      assert.deepEqual(removeLabels(), before);
      assert.deepEqual(shownPatterns(), ["a.example", "xn--bcher-kva.example", "c.example"]);
      await submit("b.example");
      assert.deepEqual(shownPatterns(), ["a.example", "b.example", "xn--bcher-kva.example", "c.example"]);
      assert.equal(toggles()[0]?.getAttribute("aria-pressed"), "true");
    });
  });

  it("enables Add only while the field has text", async () => {
    await start();
    const add = byId<HTMLButtonElement>(ElementId.ExclusionAdd);
    assert.equal(add.disabled, true);
    const input = byId<HTMLInputElement>(ElementId.ExclusionInput);
    input.value = "example.com";
    input.dispatchEvent(new window.Event("input") as unknown as Event);
    assert.equal(add.disabled, false);
    await click(byId(ElementId.ExclusionClear));
    assert.equal(input.value, "");
    assert.equal(add.disabled, true);
  });

  it("adds a website in its normalised form and empties the field", async () => {
    const { settings } = await start(ascii("b.example"));
    await submit("https://WWW.Example.com/path");
    assert.deepEqual(settings.data.autoMuteExclusions, ascii("b.example", "example.com"));
    assert.deepEqual(shownPatterns(), ["b.example", "example.com"]);
    assert.equal(byId<HTMLInputElement>(ElementId.ExclusionInput).value, "");
    assert.equal(byId(ElementId.ExclusionError).hidden, true);
  });

  it("does not add a website twice", async () => {
    const { settings } = await start(ascii("example.com"));
    await submit("www.example.com");
    assert.deepEqual(settings.data.autoMuteExclusions, ascii("example.com"));
  });

  describe("internationalised domain as typed", () => {
    const rowNotes = () => {
      const list = byId(ElementId.ExclusionList);
      return {
        ascii: list.querySelector<HTMLElement>(`.${RowClass.AsciiNote}`)?.hidden,
        idn: list.querySelector<HTMLElement>(`.${RowClass.IdnNote}`)?.hidden,
        toggle: list.querySelector(`.${RowClass.Pattern} .${RowClass.PatternToggle}`) !== null,
      };
    };

    it("shows a domain typed in its ASCII form as typed, like any ASCII domain", async () => {
      const { settings } = await start();
      await submit("XN--BCHER-KVA.example");
      assert.deepEqual(settings.data.autoMuteExclusions, ascii("xn--bcher-kva.example"));
      assert.deepEqual(shownPatterns(), ["xn--bcher-kva.example"]);
      assert.deepEqual(rowNotes(), { ascii: false, idn: true, toggle: false });
    });

    it("shows a domain typed in Unicode in Unicode, with the toggle", async () => {
      const { settings } = await start();
      await submit("bücher.example");
      assert.deepEqual(settings.data.autoMuteExclusions, unicode("xn--bcher-kva.example"));
      assert.deepEqual(shownPatterns(), ["bücher.example"]);
      assert.deepEqual(rowNotes(), { ascii: true, idn: false, toggle: true });
    });

    it("follows the form typed last when the domain is added again, keeping its place", async () => {
      const { settings } = await start([...unicode("xn--bcher-kva.example"), ...ascii("a.example")]);
      await submit("xn--bcher-kva.example");
      assert.deepEqual(settings.data.autoMuteExclusions, [...ascii("xn--bcher-kva.example"), ...ascii("a.example")]);
      assert.deepEqual(shownPatterns(), ["a.example", "xn--bcher-kva.example"]);
      await submit("bücher.example");
      assert.deepEqual(settings.data.autoMuteExclusions, [...unicode("xn--bcher-kva.example"), ...ascii("a.example")]);
      assert.deepEqual(shownPatterns(), ["a.example", "bücher.example"]);
    });
  });

  it("shortens a long website in the middle, keeping the full name for screen readers and the tooltip", async () => {
    const long = `${"a".repeat(60)}.example`;
    await start(ascii(long));
    const cell = byId(ElementId.ExclusionList).querySelector<HTMLElement>(`.${RowClass.Pattern}`);
    const [visible, full] = [...(cell?.children ?? [])] as HTMLElement[];
    assert.equal(cell?.title, long);
    assert.equal(visible?.getAttribute("aria-hidden"), "true");
    assert.ok(visible && visible.textContent.length < long.length);
    assert.equal(full?.textContent, long);
    assert.equal(full?.className, VISUALLY_HIDDEN_CLASS);
  });

  it("explains when saving fails, keeping the typed website", async () => {
    const { settings } = await start();
    settings.set = async () => {
      throw new Error("quota");
    };
    await submit("example.com");
    assert.equal(byId(ElementId.ExclusionError).hidden, false);
    assert.equal(byId(ElementId.ExclusionError).textContent, `${MessageId.SaveFailed}(quota)`);
    assert.equal(byId<HTMLInputElement>(ElementId.ExclusionInput).value, "example.com");
  });

  it("explains invalid input without asking for the permission or saving", async () => {
    const { settings, permissions } = await start();
    await submit("*.");
    assert.equal(byId(ElementId.ExclusionError).hidden, false);
    assert.equal(permissions.state.requests, 0);
    assert.deepEqual(settings.data.autoMuteExclusions, []);
  });

  it("does not save when tab access is refused", async () => {
    const { settings } = await start([], { has: false, granted: false });
    await submit("example.com");
    assert.equal(byId(ElementId.ExclusionError).textContent, MessageId.PermissionDenied);
    assert.deepEqual(settings.data.autoMuteExclusions, []);
    assert.equal(byId<HTMLInputElement>(ElementId.ExclusionInput).value, "example.com");
  });

  it("removes one website with its button", async () => {
    const { settings } = await start(ascii("a.example", "b.example"));
    const [first] = removeButtons();
    assert.ok(first);
    await click(first);
    assert.deepEqual(settings.data.autoMuteExclusions, ascii("b.example"));
    assert.deepEqual(shownPatterns(), ["b.example"]);
  });

  it("toggles the order with the Website header", async () => {
    await start(ascii("a.example", "c.example", "b.example"));
    await click(byId(ElementId.ExclusionSort));
    assert.deepEqual(shownPatterns(), ["c.example", "b.example", "a.example"]);
    assert.equal(byId(ElementId.ExclusionSortHeader).getAttribute("aria-sort"), "descending");
    await click(byId(ElementId.ExclusionSort));
    assert.deepEqual(shownPatterns(), ["a.example", "b.example", "c.example"]);
    assert.equal(byId(ElementId.ExclusionSortHeader).getAttribute("aria-sort"), "ascending");
  });

  describe("Remove all", () => {
    it("asks first, focusing the harmless answer, and No keeps the list", async () => {
      const { settings } = await start(ascii("a.example"));
      await click(byId(ElementId.ExclusionsRemoveAll));
      assert.equal(byId(ElementId.ExclusionsRemoveAllConfirm).hidden, false);
      assert.equal(byId(ElementId.ExclusionsRemoveAll).hidden, true);
      assert.equal(document.activeElement, byId(ElementId.ExclusionsRemoveAllNo));

      await click(byId(ElementId.ExclusionsRemoveAllNo));
      assert.equal(byId(ElementId.ExclusionsRemoveAllConfirm).hidden, true);
      assert.equal(document.activeElement, byId(ElementId.ExclusionsRemoveAll));
      assert.deepEqual(settings.data.autoMuteExclusions, ascii("a.example"));
    });

    it("closes the question with Escape", async () => {
      await start(ascii("a.example"));
      await click(byId(ElementId.ExclusionsRemoveAll));
      byId(ElementId.ExclusionsRemoveAllConfirm).dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }) as unknown as Event,
      );
      assert.equal(byId(ElementId.ExclusionsRemoveAllConfirm).hidden, true);
      assert.equal(byId(ElementId.ExclusionsRemoveAll).hidden, false);
    });

    it("Yes empties the list and returns focus to the field", async () => {
      const { settings } = await start(ascii("a.example", "b.example"));
      await click(byId(ElementId.ExclusionsRemoveAll));
      await click(byId(ElementId.ExclusionsRemoveAllYes));
      assert.deepEqual(settings.data.autoMuteExclusions, []);
      assert.deepEqual(shownPatterns(), []);
      assert.equal(byId(ElementId.ExclusionsRemoveAllConfirm).hidden, true);
      assert.equal(document.activeElement, byId(ElementId.ExclusionInput));
    });
  });

  it("follows a change made in another options page", async () => {
    const { settings, onStorageChanged } = await start(ascii("a.example"));
    await settings.set({ autoMuteExclusions: ascii("a.example", "z.example") });
    onStorageChanged.emit({ autoMuteExclusions: { newValue: ascii("a.example", "z.example") } }, "sync");
    await settle();
    assert.deepEqual(shownPatterns(), ["a.example", "z.example"]);
  });

  it("ignores changes in storage areas that never hold settings", async () => {
    const { settings, onStorageChanged } = await start(ascii("a.example"));
    await settings.set({ autoMuteExclusions: ascii("z.example") });
    // storage.local holds the settings only while sync is off, and the switch is checked on each read.
    onStorageChanged.emit({ autoMuteExclusions: { newValue: ascii("z.example") } }, "session");
    await settle();
    assert.deepEqual(shownPatterns(), ["a.example"]);
  });

  describe("containers", () => {
    const containerNotes = () => [...byId(ElementId.ExclusionList).querySelectorAll<HTMLElement>(`.${RowClass.ContainerNote}`)];

    it("lists containers by number after the websites, each with its id on a container icon", async () => {
      await start(ascii("a.example"), undefined, ["firefox-container-10", "firefox-container-2"]);
      assert.deepEqual(shownPatterns(), ["a.example", `${MessageId.ContainerLabel}(2)`, `${MessageId.ContainerLabel}(10)`]);
      assert.deepEqual(
        containerNotes().map((note) => note.getAttribute("aria-label")),
        [`${MessageId.ContainerNote}(firefox-container-2)`, `${MessageId.ContainerNote}(firefox-container-10)`],
      );
      assert.equal(removeButtons()[1]?.getAttribute("aria-label"), `${MessageId.ExclusionRemoveLabel}(${MessageId.ContainerLabel}(2))`);
    });

    it("explains the container numbers under the table only while a container is listed", async () => {
      await start(ascii("a.example"));
      assert.equal(byId(ElementId.ExclusionsContainerIdNote).hidden, true);
      loadOptionsPage();
      await start([], undefined, ["firefox-container-1"]);
      assert.equal(byId(ElementId.ExclusionsContainerIdNote).hidden, false);
    });

    it("counts as an exception for the empty note and Remove all", async () => {
      await start([], undefined, ["firefox-container-1"]);
      assert.equal(byId(ElementId.ExclusionsEmpty).hidden, true);
      assert.equal(byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll).disabled, false);
    });

    it("removes one container with its button", async () => {
      const { local } = await start(ascii("a.example"), undefined, ["firefox-container-1", "firefox-container-2"]);
      await click(removeButtons()[1] as HTMLElement);
      assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], ["firefox-container-2"]);
      assert.deepEqual(shownPatterns(), ["a.example", `${MessageId.ContainerLabel}(2)`]);
    });

    it("Remove all clears websites and containers", async () => {
      const { settings, local } = await start(ascii("a.example"), undefined, ["firefox-container-1"]);
      await click(byId(ElementId.ExclusionsRemoveAll));
      await click(byId(ElementId.ExclusionsRemoveAllYes));
      assert.deepEqual(settings.data.autoMuteExclusions, []);
      assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], []);
      assert.deepEqual(shownPatterns(), []);
    });

    it("follows a container added from the tab menu", async () => {
      const { local, onStorageChanged } = await start();
      await local.set({ [CONTAINER_EXCLUSIONS_KEY]: ["firefox-container-4"] });
      onStorageChanged.emit({ [CONTAINER_EXCLUSIONS_KEY]: { newValue: ["firefox-container-4"] } }, "local");
      await settle();
      assert.deepEqual(shownPatterns(), [`${MessageId.ContainerLabel}(4)`]);
    });

    it("needs no tab access", async () => {
      await start([], { has: false }, ["firefox-container-1"]);
      assert.equal(byId(ElementId.TabAccess).hidden, true);
    });
  });

  describe("tab access", () => {
    it("points out missing tab access while there are exceptions", async () => {
      await start(ascii("a.example"), { has: false });
      assert.equal(byId(ElementId.ExclusionsAccessNote).hidden, false);
      assert.equal(byId(ElementId.TabAccess).hidden, false);
    });

    it("stays quiet with tab access, or without exceptions", async () => {
      await start(ascii("a.example"), { has: true });
      assert.equal(byId(ElementId.TabAccess).hidden, true);
      loadOptionsPage();
      await start([], { has: false });
      assert.equal(byId(ElementId.TabAccess).hidden, true);
    });

    it("follows the localhost exception changed in another options page", async () => {
      const { settings, onStorageChanged } = await start([], { has: false });
      await settings.set({ [SettingKey.AutoMuteExclusionsLocalhost]: true });
      onStorageChanged.emit({ [SettingKey.AutoMuteExclusionsLocalhost]: { newValue: true } }, "sync");
      await settle();
      assert.equal(byId(ElementId.TabAccess).hidden, false);
    });
  });
});
