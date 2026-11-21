import type { ReadableStorage, WritableStorage } from "./settings.ts";
import type { ValueOf } from "./types.ts";

/**
 * The options page's look: Firefox's classic settings style or its Nova redesign. Extensions cannot read
 * the browser.nova.enabled pref, so "auto" goes by the Firefox version that turned Nova on by default.
 */
export const Look = {
  Auto: "auto",
  Classic: "classic",
  Nova: "nova",
} as const;

export type Look = ValueOf<typeof Look>;
export type ResolvedLook = Exclude<Look, typeof Look.Auto>;

/**
 * Storage key of the chosen look, kept with the other settings (see settings-storage.ts). "auto" syncs as itself and is
 * resolved on each device by that Firefox's version.
 */
export const LOOK_KEY = "optionsLook";

/** First Firefox version with Nova on by default. */
export const NOVA_DEFAULT_MAJOR = 157;

export function isLook(value: unknown): value is Look {
  return Object.values<unknown>(Look).includes(value);
}

/** Reads the chosen look, "auto" when unset or malformed. */
export async function readLook(storage: ReadableStorage): Promise<Look> {
  const value = (await storage.get(LOOK_KEY))[LOOK_KEY];
  return isLook(value) ? value : Look.Auto;
}

export async function saveLook(storage: WritableStorage, look: Look): Promise<void> {
  await storage.set({ [LOOK_KEY]: look });
}

/** The look to show; "auto" picks Nova from NOVA_DEFAULT_MAJOR on, and Classic for an unreadable version. */
export function resolveLook(look: Look, firefoxVersion: string): ResolvedLook {
  if (look !== Look.Auto) return look;
  const major = Number.parseInt(firefoxVersion, 10);
  return major >= NOVA_DEFAULT_MAJOR ? Look.Nova : Look.Classic;
}

/**
 * The options page's colours. "auto" leaves it to prefers-color-scheme, which on extension pages follows
 * Firefox's Website appearance setting (by default the Firefox theme).
 */
export const Theme = {
  Auto: "auto",
  Light: "light",
  Dark: "dark",
} as const;

export type Theme = ValueOf<typeof Theme>;

/** Storage key of the chosen theme, kept with the other settings (see settings-storage.ts). */
export const THEME_KEY = "optionsTheme";

export function isTheme(value: unknown): value is Theme {
  return Object.values<unknown>(Theme).includes(value);
}

/** Reads the chosen theme, "auto" when unset or malformed. */
export async function readTheme(storage: ReadableStorage): Promise<Theme> {
  const value = (await storage.get(THEME_KEY))[THEME_KEY];
  return isTheme(value) ? value : Theme.Auto;
}

export async function saveTheme(storage: WritableStorage, theme: Theme): Promise<void> {
  await storage.set({ [THEME_KEY]: theme });
}
