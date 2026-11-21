import {
  isLook,
  isTheme,
  LOOK_KEY,
  Look,
  type ResolvedLook,
  readLook,
  readTheme,
  resolveLook,
  saveLook,
  saveTheme,
  THEME_KEY,
  Theme,
} from "../lib/appearance.ts";
import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import { settingsChanged } from "../lib/settings-storage.ts";
import { byId, errorMessage, showError } from "../ui/dom.ts";
import type { LookCache, LookDeps } from "./deps.ts";
import { ElementId } from "./elements.ts";

/**
 * Remember the last look and theme shown, so the page opens in them before the storage and version reads
 * finish.
 */
const LOOK_CACHE_KEY = "resolvedLook";
const THEME_CACHE_KEY = "theme";

function remember(cache: LookCache, key: string, value: string): void {
  try {
    cache().setItem(key, value);
  } catch {
    // Without site data the page still works; it may only open in the wrong look for a moment.
  }
}

function showLook(look: ResolvedLook, cache: LookCache): void {
  document.documentElement.dataset.look = look;
  remember(cache, LOOK_CACHE_KEY, look);
}

/** Sets the theme options.css follows; "auto" leaves it to prefers-color-scheme. */
function showTheme(theme: Theme, cache: LookCache): void {
  document.documentElement.dataset.theme = theme;
  remember(cache, THEME_CACHE_KEY, theme);
}

/** Runs before anything else on the page, so it never paints in the wrong look or theme. */
export function showCachedAppearance(cache: LookCache): void {
  try {
    const look = cache().getItem(LOOK_CACHE_KEY);
    if (look === Look.Classic || look === Look.Nova) {
      document.documentElement.dataset.look = look;
    }
    const theme = cache().getItem(THEME_CACHE_KEY);
    if (isTheme(theme)) {
      document.documentElement.dataset.theme = theme;
    }
  } catch {
    // See remember().
  }
}

const LOOK_RADIOS = {
  [Look.Auto]: ElementId.LookAuto,
  [Look.Classic]: ElementId.LookClassic,
  [Look.Nova]: ElementId.LookNova,
} as const satisfies Record<Look, string>;

/** Shows a look in the radios, and on the page the look it resolves to. */
function showLookControls(look: Look, firefoxVersion: string, cache: LookCache): void {
  for (const [radioLook, id] of Object.entries(LOOK_RADIOS)) {
    byId<HTMLInputElement>(id).checked = radioLook === look;
  }
  showLook(resolveLook(look, firefoxVersion), cache);
}

async function renderLook(deps: LookDeps, firefoxVersion: string): Promise<void> {
  showLookControls(await readLook(deps.look), firefoxVersion, deps.cache);
}

const THEME_RADIOS = {
  [Theme.Auto]: ElementId.ThemeAuto,
  [Theme.Light]: ElementId.ThemeLight,
  [Theme.Dark]: ElementId.ThemeDark,
} as const satisfies Record<Theme, string>;

function showThemeControls(theme: Theme, cache: LookCache): void {
  for (const [radioTheme, id] of Object.entries(THEME_RADIOS)) {
    byId<HTMLInputElement>(id).checked = radioTheme === theme;
  }
  showTheme(theme, cache);
}

async function renderTheme(deps: LookDeps): Promise<void> {
  showThemeControls(await readTheme(deps.look), deps.cache);
}

export async function initAppearance(deps: LookDeps): Promise<void> {
  const { look: storage, cache, t } = deps;
  const { version } = await deps.runtime.getBrowserInfo();
  await Promise.all([renderLook(deps, version), renderTheme(deps)]);
  const error = byId(ElementId.LookError);
  /** Shows a choice at once and saves it; storage.onChanged then updates any other open options page. */
  const save = (show: () => void, write: () => Promise<void>, render: () => Promise<void>) => {
    show();
    write()
      .then(() => {
        error.hidden = true;
      })
      .catch((e: unknown) => {
        showError(error, t(MessageId.SaveFailed, errorMessage(e)));
        render().catch(logError(LogContext.RenderLook));
      });
  };
  const saveLookChoice = (look: Look) =>
    save(
      () => showLookControls(look, version, cache),
      () => saveLook(storage, look),
      () => renderLook(deps, version),
    );
  for (const id of Object.values(LOOK_RADIOS)) {
    const radio = byId<HTMLInputElement>(id);
    radio.addEventListener("change", () => {
      if (radio.checked && isLook(radio.value)) saveLookChoice(radio.value);
    });
  }
  for (const id of Object.values(THEME_RADIOS)) {
    const radio = byId<HTMLInputElement>(id);
    radio.addEventListener("change", () => {
      const theme = radio.value;
      if (!radio.checked || !isTheme(theme)) return;
      save(
        () => showThemeControls(theme, cache),
        () => saveTheme(storage, theme),
        () => renderTheme(deps),
      );
    });
  }
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (settingsChanged(changes, areaName, [LOOK_KEY])) {
      renderLook(deps, version).catch(logError(LogContext.RenderLook));
    }
    if (settingsChanged(changes, areaName, [THEME_KEY])) {
      renderTheme(deps).catch(logError(LogContext.RenderTheme));
    }
  });
}
