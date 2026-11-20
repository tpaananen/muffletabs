import { type Exclusion, isExclusion } from "./exclusions.ts";

export interface Settings {
  /** Mute tabs created in normal windows. */
  autoMuteNormal: boolean;
  /** Mute tabs created in private windows (needs "Run in Private Windows"). */
  autoMutePrivate: boolean;
  /** Host patterns where auto-mute is lifted, see exclusions.ts. */
  autoMuteExclusions: Exclusion[];
  /** Apply the exclusions to tabs in private windows too. */
  autoMuteExclusionsPrivate: boolean;
  /** Treat local addresses (localhost, loopback IPs) on any port as an exclusion. */
  autoMuteExclusionsLocalhost: boolean;
  /** Show "Allow sound on this website in new tabs" in the tab context menu. */
  tabMenu: boolean;
}

/** Storage keys of the settings, for code that handles keys by name (storage.onChanged, element ids). */
export const SettingKey = {
  AutoMuteNormal: "autoMuteNormal",
  AutoMutePrivate: "autoMutePrivate",
  AutoMuteExclusions: "autoMuteExclusions",
  AutoMuteExclusionsPrivate: "autoMuteExclusionsPrivate",
  AutoMuteExclusionsLocalhost: "autoMuteExclusionsLocalhost",
  TabMenu: "tabMenu",
} as const satisfies Record<string, keyof Settings>;

export const BOOLEAN_SETTING_KEYS = [
  SettingKey.AutoMuteNormal,
  SettingKey.AutoMutePrivate,
  SettingKey.AutoMuteExclusionsPrivate,
  SettingKey.AutoMuteExclusionsLocalhost,
  SettingKey.TabMenu,
] as const;

export type BooleanSettingKey = (typeof BOOLEAN_SETTING_KEYS)[number];

export const SETTING_KEYS: readonly (keyof Settings)[] = [...BOOLEAN_SETTING_KEYS, SettingKey.AutoMuteExclusions];

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  autoMuteNormal: true,
  autoMutePrivate: true,
  autoMuteExclusions: [],
  autoMuteExclusionsPrivate: true,
  autoMuteExclusionsLocalhost: false,
  tabMenu: true,
};

/**
 * The defaults on a platform, by runtime.getPlatformInfo() os. On macOS the tab menu item starts off: Firefox's
 * native context menus there leave dead copies of it in the tab menu.
 */
export function platformDefaults(os: string): Readonly<Settings> {
  return os === "mac" ? { ...DEFAULT_SETTINGS, tabMenu: false } : DEFAULT_SETTINGS;
}

export type StorageArea = Pick<browser.storage.StorageArea, "get" | "set">;
export type RemovableStorageArea = Pick<browser.storage.StorageArea, "get" | "set" | "remove">;

/** Reads settings from storage, filling in defaults for anything unset or malformed. */
export async function getSettings(storage: StorageArea, defaults: Readonly<Settings> = DEFAULT_SETTINGS): Promise<Settings> {
  const stored = await storage.get([...SETTING_KEYS]);
  const settings: Settings = { ...defaults, autoMuteExclusions: [] };
  for (const key of BOOLEAN_SETTING_KEYS) {
    const value = stored[key];
    if (typeof value === "boolean") {
      settings[key] = value;
    }
  }
  const exclusions = stored[SettingKey.AutoMuteExclusions];
  if (Array.isArray(exclusions)) {
    // Synced values come from other devices, so they get the same checks as typed input.
    // A pattern counts once; the first entry decides its form.
    const byPattern = new Map<string, Exclusion>();
    for (const exclusion of exclusions.filter(isExclusion)) {
      if (!byPattern.has(exclusion.pattern)) byPattern.set(exclusion.pattern, { pattern: exclusion.pattern, form: exclusion.form });
    }
    settings.autoMuteExclusions = [...byPattern.values()];
  }
  return settings;
}

export async function saveSettings(storage: StorageArea, changes: Partial<Settings>): Promise<void> {
  await storage.set(changes);
}

/**
 * Moves settings saved by earlier versions in storage.local to storage.sync.
 * Values already in `to` win, so running it again changes nothing.
 */
export async function migrateSettings(from: RemovableStorageArea, to: StorageArea): Promise<void> {
  const old = await from.get([...SETTING_KEYS]);
  const keys = Object.keys(old);
  if (keys.length === 0) return;
  const current = await to.get(keys);
  const missing = Object.fromEntries(Object.entries(old).filter(([key]) => !(key in current)));
  if (Object.keys(missing).length > 0) {
    await to.set(missing);
  }
  await from.remove(keys);
}
