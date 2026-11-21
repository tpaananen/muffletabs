/**
 * Converts a keydown event to the shortcut format used by the manifest
 * `commands` key and `commands.update()`, e.g. "Ctrl+Shift+M".
 */

import { MessageId } from "./messages.ts";

/** Which modifier keys a keyboard event had held. */
export type ModifierKeys = Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

/** What shortcut handling reads of a keyboard event: the key, its position and the modifiers held. */
export type KeyEventLike = ModifierKeys & Pick<KeyboardEvent, "key" | "code">;

export type ShortcutResult = { kind: "incomplete" } | { kind: "invalid"; messageId: MessageId } | { kind: "shortcut"; shortcut: string };

export interface CommandShortcut {
  name?: string;
  description?: string;
  shortcut?: string;
}

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ShiftLeft",
  "ShiftRight",
  "MetaLeft",
  "MetaRight",
  "OSLeft",
  "OSRight",
]);

const NAMED_KEYS: Record<string, string> = {
  Comma: "Comma",
  Period: "Period",
  Space: "Space",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Insert: "Insert",
  Delete: "Delete",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
};

const MEDIA_KEYS: Record<string, string> = {
  MediaPlayPause: "MediaPlayPause",
  MediaStop: "MediaStop",
  MediaTrackNext: "MediaNextTrack",
  MediaTrackPrevious: "MediaPrevTrack",
};

const TYPED_PUNCTUATION: Record<string, string> = {
  ",": "Comma",
  ".": "Period",
};

function keyName(event: KeyEventLike): string | undefined {
  // Firefox matches letter, comma and period shortcuts by the character the
  // key types, so follow the keyboard layout (AZERTY's A key reports code
  // "KeyQ"). Other keys, and keys that type something else (Shift+digit,
  // Option+letter on macOS, non-Latin layouts), fall back to the key position.
  if (/^[a-z]$/i.test(event.key)) return event.key.toUpperCase();
  const punctuation = TYPED_PUNCTUATION[event.key];
  if (punctuation) return punctuation;

  const { code } = event;
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1];
  if (/^F([1-9]|1[0-9])$/.test(code)) return code;
  return NAMED_KEYS[code] ?? MEDIA_KEYS[code];
}

export function keyEventToShortcut(event: KeyEventLike, isMac: boolean): ShortcutResult {
  if (MODIFIER_CODES.has(event.code)) {
    return { kind: "incomplete" };
  }

  const key = keyName(event);
  if (key === undefined) {
    return { kind: "invalid", messageId: MessageId.ShortcutKeyNotAllowed };
  }

  const modifiers: string[] = [];
  if (isMac) {
    if (event.metaKey) modifiers.push("Command");
    if (event.ctrlKey) modifiers.push("MacCtrl");
  } else {
    if (event.metaKey) {
      return { kind: "invalid", messageId: MessageId.ShortcutSuperKey };
    }
    if (event.ctrlKey) modifiers.push("Ctrl");
  }
  if (event.altKey) modifiers.push("Alt");

  const isMedia = event.code in MEDIA_KEYS;
  const isFunction = /^F\d+$/.test(key);

  if (isMedia) {
    if (modifiers.length > 0 || event.shiftKey) {
      return { kind: "invalid", messageId: MessageId.ShortcutMediaModifiers };
    }
    return { kind: "shortcut", shortcut: key };
  }

  if (modifiers.length === 0 && !isFunction) {
    return { kind: "invalid", messageId: isMac ? MessageId.ShortcutNeedModifierMac : MessageId.ShortcutNeedModifier };
  }

  if (event.shiftKey) modifiers.push("Shift");
  if (modifiers.length > 2) {
    return { kind: "invalid", messageId: MessageId.ShortcutTooManyModifiers };
  }

  return { kind: "shortcut", shortcut: [...modifiers, key].join("+") };
}

/**
 * Canonical form for comparing shortcuts: lower case, modifiers sorted, and
 * on macOS "Ctrl" read as "Command", which is what Firefox does with it.
 */
export function normaliseShortcut(shortcut: string, isMac: boolean): string {
  const parts = shortcut
    .split("+")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .map((part) => (isMac && part === "ctrl" ? "command" : part));
  const key = parts.pop() ?? "";
  return [...parts.sort(), key].join("+");
}

/** Returns another command that already uses `shortcut`, if any. */
export function findShortcutConflict<T extends CommandShortcut>(
  shortcut: string,
  ownName: string,
  commands: readonly T[],
  isMac: boolean,
): T | undefined {
  if (!shortcut) return undefined;
  const wanted = normaliseShortcut(shortcut, isMac);
  return commands.find(
    (command) => command.name !== ownName && !!command.shortcut && normaliseShortcut(command.shortcut, isMac) === wanted,
  );
}

/** macOS modifier symbols, in the order macOS menus show them. */
const MAC_MODIFIER_SYMBOLS: readonly [string, string][] = [
  ["macctrl", "⌃"],
  ["alt", "⌥"],
  ["shift", "⇧"],
  ["command", "⌘"],
];

/** Keys shown as the character or arrow they stand for. */
const KEY_DISPLAY: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
};

/**
 * Shows a shortcut the way Firefox's own settings do: modifier symbols on
 * macOS ("⇧⌘M"), "Ctrl+Shift+M" elsewhere.
 */
export function formatShortcut(shortcut: string, isMac: boolean): string {
  const parts = shortcut
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  const key = parts.pop();
  if (key === undefined) return "";
  const keyText = KEY_DISPLAY[key] ?? key;
  if (!isMac) return [...parts, keyText].join("+");
  // On macOS Firefox reads "Ctrl" as Command.
  const modifiers = new Set(parts.map((part) => part.toLowerCase()).map((part) => (part === "ctrl" ? "command" : part)));
  return MAC_MODIFIER_SYMBOLS.filter(([name]) => modifiers.has(name))
    .map(([, symbol]) => symbol)
    .concat(keyText)
    .join("");
}

/** The modifiers held in `event`, shown like formatShortcut() while a shortcut is being recorded. */
export function formatHeldModifiers(event: ModifierKeys, isMac: boolean): string {
  if (isMac) {
    const held = [event.ctrlKey && "⌃", event.altKey && "⌥", event.shiftKey && "⇧", event.metaKey && "⌘"];
    return held.filter(Boolean).join("");
  }
  const held = [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift"].filter(Boolean);
  return held.map((name) => `${name}+`).join("");
}
