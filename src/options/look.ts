import {
  isLook,
  LOOK_AREA,
  LOOK_KEY,
  Look,
  lookForAutomatic,
  type ResolvedLook,
  readLook,
  resolveLook,
  saveLook,
} from "../lib/appearance.ts";
import { MessageId } from "../lib/messages.ts";
import type { LookCache, LookDeps } from "./deps.ts";
import { byId, errorMessage, showError } from "./dom.ts";
import { ElementId } from "./elements.ts";

/** Remembers the last look shown, so the page opens in it before the storage and version reads finish. */
const LOOK_CACHE_KEY = "resolvedLook";

function showLook(look: ResolvedLook, cache: LookCache): void {
  document.documentElement.dataset.look = look;
  try {
    cache().setItem(LOOK_CACHE_KEY, look);
  } catch {
    // Without site data the page still works; it may only open in the wrong look for a moment.
  }
}

/** Runs before anything else on the page, so it never paints in the wrong look. */
export function showCachedLook(cache: LookCache): void {
  try {
    const cached = cache().getItem(LOOK_CACHE_KEY);
    if (cached === Look.Classic || cached === Look.Nova) {
      document.documentElement.dataset.look = cached;
    }
  } catch {
    // See showLook().
  }
}

const LOOK_RADIOS = {
  [Look.Classic]: ElementId.LookClassic,
  [Look.Nova]: ElementId.LookNova,
} as const satisfies Record<ResolvedLook, string>;

/** Shows a look in the controls and the page; with Automatic on, the radios are disabled and show its pick. */
function showLookControls(look: Look, firefoxVersion: string, cache: LookCache): void {
  const resolved = resolveLook(look, firefoxVersion);
  byId<HTMLInputElement>(ElementId.LookAuto).checked = look === Look.Auto;
  for (const [radioLook, id] of Object.entries(LOOK_RADIOS)) {
    const radio = byId<HTMLInputElement>(id);
    radio.checked = radioLook === resolved;
    radio.disabled = look === Look.Auto;
  }
  showLook(resolved, cache);
}

async function renderLook(deps: LookDeps, firefoxVersion: string): Promise<void> {
  showLookControls(await readLook(deps.look), firefoxVersion, deps.cache);
}

export async function initAppearance(deps: LookDeps): Promise<void> {
  const { look: storage, cache, t } = deps;
  const { version } = await deps.runtime.getBrowserInfo();
  await renderLook(deps, version);
  const error = byId(ElementId.LookError);
  const auto = byId<HTMLInputElement>(ElementId.LookAuto);
  const save = (look: Look) => {
    // Shown at once; storage.onChanged then updates any other open options page.
    showLookControls(look, version, cache);
    saveLook(storage, look)
      .then(() => {
        error.hidden = true;
      })
      .catch((e: unknown) => {
        showError(error, t(MessageId.SaveFailed, errorMessage(e)));
        renderLook(deps, version).catch(console.error);
      });
  };
  auto.addEventListener("change", () => save(lookForAutomatic(auto.checked, version)));
  for (const id of Object.values(LOOK_RADIOS)) {
    const radio = byId<HTMLInputElement>(id);
    radio.addEventListener("change", () => {
      if (radio.checked && isLook(radio.value)) save(radio.value);
    });
  }
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (areaName === LOOK_AREA && LOOK_KEY in changes) {
      renderLook(deps, version).catch(console.error);
    }
  });
}
