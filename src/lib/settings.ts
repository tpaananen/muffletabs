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
  /** Show the "Muffle Tabs" submenu in the tab context menu: the website and container exception items. */
  tabMenu: boolean;
}

/** The website exceptions, which the tab menu's website items read and change. */
export type ExceptionSettings = Pick<Settings, "autoMuteExclusions">;

export type StorageArea = Pick<browser.storage.StorageArea, "get" | "set">;
export type RemovableStorageArea = Pick<browser.storage.StorageArea, "get" | "set" | "remove">;
/** A storage area that is only read from. */
export type ReadableStorage = Pick<StorageArea, "get">;
/** A storage area that is only written to. */
export type WritableStorage = Pick<StorageArea, "set">;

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

/** The on/off settings, which the options page shows as checkboxes. */
export type BooleanSettings = Pick<Settings, BooleanSettingKey>;

export const SETTING_KEYS: readonly (keyof Settings)[] = [...BOOLEAN_SETTING_KEYS, SettingKey.AutoMuteExclusions];

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  autoMuteNormal: true,
  autoMutePrivate: true,
  autoMuteExclusions: [],
  autoMuteExclusionsPrivate: true,
  autoMuteExclusionsLocalhost: false,
  tabMenu: true,
};

/** Reads settings from storage, filling in defaults for anything unset or malformed. */
export async function getSettings(storage: StorageArea): Promise<Settings> {
  const stored = await storage.get([...SETTING_KEYS]);
  const settings: Settings = { ...DEFAULT_SETTINGS, autoMuteExclusions: [] };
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
