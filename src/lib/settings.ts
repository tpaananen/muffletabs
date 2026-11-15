export interface Settings {
  /** Mute tabs created in normal windows. */
  autoMuteNormal: boolean;
  /** Mute tabs created in private windows (needs "Run in Private Windows"). */
  autoMutePrivate: boolean;
  /** Host patterns where auto-mute is lifted, see exclusions.ts. */
  autoMuteExclusions: string[];
}

export type BooleanSettingKey = "autoMuteNormal" | "autoMutePrivate";

export const BOOLEAN_SETTING_KEYS: readonly BooleanSettingKey[] = ["autoMuteNormal", "autoMutePrivate"];

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  autoMuteNormal: true,
  autoMutePrivate: true,
  autoMuteExclusions: [],
};

export type StorageArea = Pick<browser.storage.StorageArea, "get" | "set">;

/** Reads settings from storage, filling in defaults for anything unset or malformed. */
export async function getSettings(storage: StorageArea): Promise<Settings> {
  const stored = await storage.get([...BOOLEAN_SETTING_KEYS, "autoMuteExclusions"]);
  const settings: Settings = { ...DEFAULT_SETTINGS, autoMuteExclusions: [] };
  for (const key of BOOLEAN_SETTING_KEYS) {
    const value = stored[key];
    if (typeof value === "boolean") {
      settings[key] = value;
    }
  }
  const exclusions = stored.autoMuteExclusions;
  if (Array.isArray(exclusions)) {
    settings.autoMuteExclusions = exclusions.filter((p): p is string => typeof p === "string");
  }
  return settings;
}

export async function saveSettings(storage: StorageArea, changes: Partial<Settings>): Promise<void> {
  await storage.set(changes);
}
