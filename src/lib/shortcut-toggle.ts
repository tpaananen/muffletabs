/**
 * Keyboard shortcuts can be switched off as a whole. Firefox reserves every
 * bound key combination, so "off" clears the bindings rather than ignoring
 * the commands, and keeps what they were in storage.local to restore them.
 * Shortcuts are per device, and so is this switch.
 */

import { createSerialTaskQueue } from "./serial-task-queue.ts";
import type { StorageArea } from "./settings.ts";
import type { StorageChanges } from "./settings-storage.ts";
import type { CommandShortcut } from "./shortcut.ts";

export interface ShortcutToggleDeps {
  commands: {
    getAll(): Promise<CommandShortcut[]>;
    update(detail: { name: string; shortcut: string }): Promise<void>;
  };
  local: StorageArea;
}

type NamedCommand = CommandShortcut & { name: string };

/** storage.local keys. */
export const ShortcutStorageKey = {
  /** True once the user turned shortcuts on; missing or false means off. */
  Enabled: "shortcutsEnabled",
  /** Command name → shortcut it had before shortcuts were turned off. */
  Saved: "savedShortcuts",
} as const;

/** The storage.onChanged area name of the storage above. */
const SHORTCUTS_AREA = "local";

/** Whether a storage.onChanged event changed the switch or the kept shortcuts. */
export function shortcutStorageChanged(changes: StorageChanges, areaName: string): boolean {
  return areaName === SHORTCUTS_AREA && Object.values(ShortcutStorageKey).some((key) => key in changes);
}

// Turning on and off one at a time, so a quick double click cannot save already cleared shortcuts.
const enqueue = createSerialTaskQueue();

export async function areShortcutsEnabled(local: StorageArea): Promise<boolean> {
  const stored = await local.get(ShortcutStorageKey.Enabled);
  return stored[ShortcutStorageKey.Enabled] === true;
}

/** The shortcuts kept while shortcuts are off; empty while they are on. */
export async function readSavedShortcuts(local: StorageArea): Promise<Record<string, string>> {
  const stored = (await local.get(ShortcutStorageKey.Saved))[ShortcutStorageKey.Saved];
  if (typeof stored !== "object" || stored === null) return {};
  return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

async function readNamedCommands(deps: ShortcutToggleDeps): Promise<NamedCommand[]> {
  return (await deps.commands.getAll()).filter((c): c is NamedCommand => !!c.name);
}

/** Gives each command without a shortcut back the one saved for it. */
async function restoreShortcuts(deps: ShortcutToggleDeps, commands: NamedCommand[]): Promise<void> {
  const saved = await readSavedShortcuts(deps.local);
  await deps.local.set({ [ShortcutStorageKey.Enabled]: true, [ShortcutStorageKey.Saved]: {} });
  for (const { name, shortcut } of commands) {
    const restore = saved[name];
    if (!shortcut && restore) await deps.commands.update({ name, shortcut: restore });
  }
}

/** Saves every command's shortcut, then clears the ones that have one. */
async function clearShortcuts(deps: ShortcutToggleDeps, commands: NamedCommand[]): Promise<void> {
  // Saved before clearing, so nothing is lost if clearing fails halfway.
  const saved = Object.fromEntries(commands.map(({ name, shortcut }) => [name, shortcut ?? ""]));
  await deps.local.set({ [ShortcutStorageKey.Enabled]: false, [ShortcutStorageKey.Saved]: saved });
  for (const { name, shortcut } of commands) {
    if (shortcut) await deps.commands.update({ name, shortcut: "" });
  }
}

async function applyShortcutsEnabled(deps: ShortcutToggleDeps, enabled: boolean): Promise<void> {
  // Compared raw: a missing value is neither on nor off, so the first "off" still applies.
  const stored = await deps.local.get(ShortcutStorageKey.Enabled);
  if (stored[ShortcutStorageKey.Enabled] === enabled) return;
  const commands = await readNamedCommands(deps);
  if (enabled) await restoreShortcuts(deps, commands);
  else await clearShortcuts(deps, commands);
}

/**
 * Off: saves every command's shortcut, then clears it in Firefox. On: gives
 * each command without a shortcut back the saved one. A command that got a
 * shortcut in the meantime, e.g. in Firefox's own shortcut page, keeps it.
 * Does nothing when shortcuts already are in the requested state.
 */
export function setShortcutsEnabled(deps: ShortcutToggleDeps, enabled: boolean): Promise<void> {
  return enqueue(() => applyShortcutsEnabled(deps, enabled));
}

/**
 * Turns shortcuts off when the switch was never set, i.e. on install, so the
 * manifest's suggested shortcuts only apply once the user turns them on.
 */
export async function applyShortcutDefault(deps: ShortcutToggleDeps): Promise<void> {
  const stored = await deps.local.get(ShortcutStorageKey.Enabled);
  if (!(ShortcutStorageKey.Enabled in stored)) await setShortcutsEnabled(deps, false);
}

/**
 * A shortcut set elsewhere while shortcuts are off, e.g. in Firefox's own
 * shortcut page, turns them on: the user clearly wants to use it.
 */
export async function handleShortcutChanged(deps: ShortcutToggleDeps, newShortcut: string): Promise<void> {
  if (newShortcut && !(await areShortcutsEnabled(deps.local))) {
    await setShortcutsEnabled(deps, true);
  }
}
