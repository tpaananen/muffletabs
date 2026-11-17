import type { StorageArea } from "./settings.ts";

/**
 * The options page's look: Firefox's classic settings style or its Nova redesign. Extensions cannot read
 * the browser.nova.enabled pref, so "auto" goes by the Firefox version that turned Nova on by default.
 */
export const Look = {
  Auto: "auto",
  Classic: "classic",
  Nova: "nova",
} as const;

export type Look = (typeof Look)[keyof typeof Look];
export type ResolvedLook = Exclude<Look, typeof Look.Auto>;

/**
 * Storage key of the chosen look, in storage.sync like the other settings. "auto" syncs as itself and is
 * resolved on each device by that Firefox's version.
 */
export const LOOK_KEY = "optionsLook";

/** The storage.onChanged area name of the storage that holds the look. */
export const LOOK_AREA = "sync";

/** First Firefox version with Nova on by default. */
export const NOVA_DEFAULT_MAJOR = 157;

export function isLook(value: unknown): value is Look {
  return Object.values<unknown>(Look).includes(value);
}

/** Reads the chosen look, "auto" when unset or malformed. */
export async function readLook(storage: Pick<StorageArea, "get">): Promise<Look> {
  const value = (await storage.get(LOOK_KEY))[LOOK_KEY];
  return isLook(value) ? value : Look.Auto;
}

export async function saveLook(storage: Pick<StorageArea, "set">, look: Look): Promise<void> {
  await storage.set({ [LOOK_KEY]: look });
}

/**
 * The look to save when the Automatic checkbox changes. Turning it off keeps the look it picked, now as a
 * choice of its own, so the page does not change under the user.
 */
export function lookForAutomatic(automatic: boolean, firefoxVersion: string): Look {
  return automatic ? Look.Auto : resolveLook(Look.Auto, firefoxVersion);
}

/** The look to show; "auto" picks Nova from NOVA_DEFAULT_MAJOR on, and Classic for an unreadable version. */
export function resolveLook(look: Look, firefoxVersion: string): ResolvedLook {
  if (look !== Look.Auto) return look;
  const major = Number.parseInt(firefoxVersion, 10);
  return major >= NOVA_DEFAULT_MAJOR ? Look.Nova : Look.Classic;
}
