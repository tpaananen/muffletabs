/**
 * Converts a keydown event to the shortcut format used by the manifest
 * `commands` key and `commands.update()`, e.g. "Ctrl+Shift+M".
 */

export type KeyEventLike = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

export type ShortcutResult =
  | { kind: "incomplete" }
  | { kind: "invalid"; reason: string }
  | { kind: "shortcut"; shortcut: string };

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

function keyName(code: string): string | undefined {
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

  const key = keyName(event.code);
  if (key === undefined) {
    return { kind: "invalid", reason: "This key cannot be used in a shortcut." };
  }

  const modifiers: string[] = [];
  if (isMac) {
    if (event.metaKey) modifiers.push("Command");
    if (event.ctrlKey) modifiers.push("MacCtrl");
  } else {
    if (event.metaKey) {
      return { kind: "invalid", reason: "The Super/Windows key cannot be used in a shortcut." };
    }
    if (event.ctrlKey) modifiers.push("Ctrl");
  }
  if (event.altKey) modifiers.push("Alt");

  const isMedia = event.code in MEDIA_KEYS;
  const isFunction = /^F\d+$/.test(key);

  if (isMedia) {
    if (modifiers.length > 0 || event.shiftKey) {
      return { kind: "invalid", reason: "Media keys must be used without modifiers." };
    }
    return { kind: "shortcut", shortcut: key };
  }

  if (modifiers.length === 0 && !isFunction) {
    const needed = isMac ? "Command, Ctrl or Alt" : "Ctrl or Alt";
    return { kind: "invalid", reason: `Include ${needed}.` };
  }

  if (event.shiftKey) modifiers.push("Shift");
  if (modifiers.length > 2) {
    return { kind: "invalid", reason: "Use at most two modifier keys." };
  }

  return { kind: "shortcut", shortcut: [...modifiers, key].join("+") };
}
