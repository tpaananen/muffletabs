/**
 * Entry point of the options page, and the only place it reaches for browser.* and localStorage:
 * each section is given what it needs, see deps.ts.
 */
import { LogContext, logError } from "../lib/log.ts";
import { settingsStorage } from "../lib/settings-storage.ts";
import { createI18n } from "../ui/i18n.ts";
import { initSettings } from "./auto-mute.ts";
import type { AutoMuteDeps, ExclusionsDeps, LookCache, LookDeps, ShortcutsDeps, SyncDeps, TabAccessDeps, ToolbarDeps } from "./deps.ts";
import { initExclusions } from "./exclusions.ts";
import { initAppearance, showCachedAppearance } from "./look.ts";
import { initShortcuts } from "./shortcuts.ts";
import { initSync } from "./sync.ts";
import { initTabAccess } from "./tab-access.ts";
import { initToolbar } from "./toolbar.ts";

const lookCache: LookCache = () => localStorage;

// Before anything else, so the page never paints in the wrong look or theme.
showCachedAppearance(lookCache);

const { t, localize } = createI18n((name, substitutions) => browser.i18n.getMessage(name, substitutions));
const onStorageChanged = browser.storage.onChanged;
const { local, sync } = browser.storage;
/** storage.sync or storage.local, as the "Sync settings" switch says. */
const settings = settingsStorage(local, sync);
const { permissions, runtime } = browser;

const tabAccessDeps: TabAccessDeps = { settings, permissions };
const autoMuteDeps: AutoMuteDeps = { settings, onStorageChanged, permissions, extension: browser.extension, t };
const exclusionsDeps: ExclusionsDeps = { settings, local, onStorageChanged, permissions, t };
const lookDeps: LookDeps = { look: settings, onStorageChanged, runtime, cache: lookCache, t };
const toolbarDeps: ToolbarDeps = { permissions, action: browser.action };
const syncDeps: SyncDeps = { local, sync, onStorageChanged, t };
const shortcutsDeps: ShortcutsDeps = {
  commands: browser.commands,
  local,
  runtime,
  onStorageChanged,
  t,
};

async function init(): Promise<void> {
  localize(document);
  const { os } = await runtime.getPlatformInfo();
  initTabAccess(tabAccessDeps);
  await Promise.all([
    initAppearance(lookDeps),
    initSettings(autoMuteDeps),
    initExclusions(exclusionsDeps),
    initShortcuts(shortcutsDeps, { os, isMac: os === "mac" }),
    initSync(syncDeps),
    initToolbar(toolbarDeps),
  ]);
}

init().catch(logError(LogContext.InitOptions));
