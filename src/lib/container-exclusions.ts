/**
 * Auto-mute exceptions for Firefox containers, by the container's cookie store id ("firefox-container-3").
 *
 * Every tab reports its cookieStoreId without any permission, but a container's name, colour and icon need
 * the "contextualIdentities" permission, which cannot be optional and switches containers on in Firefox for
 * everyone. So containers are known by number only. Ids differ from one Firefox profile to another, so the
 * list is kept per device in storage.local rather than synced with the other settings.
 */

import { SortDirection } from "./exclusions.ts";
import type { Settings, StorageArea } from "./settings.ts";
import type { StorageChanges } from "./settings-storage.ts";
import type { ValueOf } from "./types.ts";

/** The settings that decide which container item the tab menu offers, see containerMenuItem(). */
export type ContainerMenuSettings = Pick<Settings, "tabMenu" | "autoMuteNormal">;

/** storage.local key of the list. */
export const CONTAINER_EXCLUSIONS_KEY = "containerExclusions";

/** The storage.onChanged area name of the storage that holds the list. */
const CONTAINER_EXCLUSIONS_AREA = "local";

/** Whether a storage.onChanged event changed the list. */
export function containerExclusionsChanged(changes: StorageChanges, areaName: string): boolean {
  return areaName === CONTAINER_EXCLUSIONS_AREA && CONTAINER_EXCLUSIONS_KEY in changes;
}

const CONTAINER_ID = /^firefox-container-([1-9]\d*)$/;

/** True for the cookie store id of a container; the default and private stores are not containers. */
export function isContainerId(value: unknown): value is string {
  return typeof value === "string" && CONTAINER_ID.test(value);
}

/** The number Firefox gave a container, which is all that is known of it here. */
export function containerNumber(id: string): string {
  return CONTAINER_ID.exec(id)?.[1] ?? id;
}

/** Reads the list, dropping anything that is not a container id and duplicates. */
export async function getContainerExclusions(local: StorageArea): Promise<string[]> {
  const stored = (await local.get(CONTAINER_EXCLUSIONS_KEY))[CONTAINER_EXCLUSIONS_KEY];
  return Array.isArray(stored) ? [...new Set(stored.filter(isContainerId))] : [];
}

async function editContainerExclusions(local: StorageArea, change: (current: string[]) => string[]): Promise<void> {
  const current = await getContainerExclusions(local);
  const next = change(current);
  if (next !== current) await local.set({ [CONTAINER_EXCLUSIONS_KEY]: next });
}

/** Adds a container to the list; does nothing for a container already there or an id that is not a container. */
export function addContainerExclusion(local: StorageArea, id: string): Promise<void> {
  return editContainerExclusions(local, (current) => (!isContainerId(id) || current.includes(id) ? current : [...current, id]));
}

export function removeContainerExclusion(local: StorageArea, id: string): Promise<void> {
  return editContainerExclusions(local, (current) => (current.includes(id) ? current.filter((c) => c !== id) : current));
}

export async function clearContainerExclusions(local: StorageArea): Promise<void> {
  await local.set({ [CONTAINER_EXCLUSIONS_KEY]: [] });
}

/** Sorts container ids by number. Returns a new array. */
export function sortContainers(ids: readonly string[], direction: SortDirection): string[] {
  const sorted = [...ids].sort((a, b) => Number(containerNumber(a)) - Number(containerNumber(b)));
  return direction === SortDirection.Descending ? sorted.reverse() : sorted;
}

/** Which container item the tab menu offers for a tab. */
export const ContainerMenuItem = {
  Allow: "allow",
  Mute: "mute",
  None: "none",
} as const;

export type ContainerMenuItem = ValueOf<typeof ContainerMenuItem>;

/**
 * The container item for a tab: none while the tab menu setting is off, outside containers, or while auto-mute
 * is off in normal windows (containers do not exist in private windows). Otherwise "mute again" for a listed
 * container, and "allow" for any other.
 */
export function containerMenuItem(
  cookieStoreId: string | undefined,
  containers: readonly string[],
  settings: ContainerMenuSettings,
): ContainerMenuItem {
  if (!settings.tabMenu || !settings.autoMuteNormal || !isContainerId(cookieStoreId)) return ContainerMenuItem.None;
  return containers.includes(cookieStoreId) ? ContainerMenuItem.Mute : ContainerMenuItem.Allow;
}
