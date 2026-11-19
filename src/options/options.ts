/**
 * Entry point of the options page, and the only place it reaches for browser.* and localStorage:
 * each section is given what it needs, see deps.ts.
 */
import { platformDefaults } from "../lib/settings.ts";
import { initSettings } from "./auto-mute.ts";
import type { AutoMuteDeps, ExclusionsDeps, LookCache, LookDeps, ShortcutsDeps, TabAccessDeps } from "./deps.ts";
import { initExclusions } from "./exclusions.ts";
import { createI18n } from "./i18n.ts";
import { initAppearance, showCachedLook } from "./look.ts";
import { initShortcuts } from "./shortcuts.ts";
import { initTabAccess } from "./tab-access.ts";

const lookCache: LookCache = () => localStorage;

// Before anything else, so the page never paints in the wrong look.
showCachedLook(lookCache);

const { t, localize } = createI18n((name, substitutions) => browser.i18n.getMessage(name, substitutions));
const onStorageChanged = browser.storage.onChanged;
const settings = browser.storage.sync;
const { permissions, runtime } = browser;

const tabAccessDeps: TabAccessDeps = { settings, permissions };
const autoMuteDeps: AutoMuteDeps = { settings, onStorageChanged, permissions, extension: browser.extension, t };
const exclusionsDeps: ExclusionsDeps = { settings, local: browser.storage.local, onStorageChanged, permissions, t };
const lookDeps: LookDeps = { look: browser.storage.sync, onStorageChanged, runtime, cache: lookCache, t };
const shortcutsDeps: ShortcutsDeps = {
  commands: browser.commands,
  local: browser.storage.local,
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
    initSettings(autoMuteDeps, platformDefaults(os)),
    initExclusions(exclusionsDeps),
    initShortcuts(shortcutsDeps, { os, isMac: os === "mac" }),
  ]);
}

init().catch(console.error);
