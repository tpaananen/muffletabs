export interface Settings {
  /** Mute tabs created in normal windows. */
  autoMuteNormal: boolean;
  /** Mute tabs created in private windows (needs "Run in Private Windows"). */
  autoMutePrivate: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  autoMuteNormal: true,
  autoMutePrivate: true,
};

export type StorageArea = Pick<browser.storage.StorageArea, "get" | "set">;

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];

/** Reads settings from storage, filling in defaults for anything unset or malformed. */
export async function getSettings(storage: StorageArea): Promise<Settings> {
  const stored = await storage.get(SETTING_KEYS);
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of SETTING_KEYS) {
    const value = stored[key];
    if (typeof value === "boolean") {
      settings[key] = value;
    }
  }
  return settings;
}

export async function saveSettings(storage: StorageArea, changes: Partial<Settings>): Promise<void> {
  await storage.set(changes);
}
