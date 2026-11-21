import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findShortcutConflict,
  formatHeldModifiers,
  formatShortcut,
  type KeyEventLike,
  keyEventToShortcut,
  normaliseShortcut,
} from "../../src/lib/shortcut.ts";

/** A keydown on a US layout; pass `key` to simulate another layout. */
function key(code: string, mods: Partial<Omit<KeyEventLike, "code">> = {}): KeyEventLike {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  const typed = letter ? (mods.shiftKey ? letter : letter.toLowerCase()) : code;
  return { code, key: typed, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods };
}

function shortcut(event: KeyEventLike, isMac = false): string | undefined {
  const result = keyEventToShortcut(event, isMac);
  return result.kind === "shortcut" ? result.shortcut : undefined;
}

describe("keyEventToShortcut", () => {
  it("builds modifier + key shortcuts", () => {
    assert.equal(shortcut(key("KeyM", { altKey: true, shiftKey: true })), "Alt+Shift+M");
    assert.equal(shortcut(key("Digit5", { ctrlKey: true })), "Ctrl+5");
    assert.equal(shortcut(key("ArrowUp", { ctrlKey: true, altKey: true })), "Ctrl+Alt+Up");
    assert.equal(shortcut(key("Comma", { key: ",", ctrlKey: true })), "Ctrl+Comma");
  });

  it("uses Command and MacCtrl on macOS", () => {
    assert.equal(shortcut(key("KeyM", { metaKey: true }), true), "Command+M");
    assert.equal(shortcut(key("KeyM", { ctrlKey: true, shiftKey: true }), true), "MacCtrl+Shift+M");
  });

  it("follows the keyboard layout for letters and punctuation", () => {
    // AZERTY: the key in QWERTY's Q position types "a"; QWERTZ swaps Y and Z.
    assert.equal(shortcut(key("KeyQ", { key: "a", altKey: true })), "Alt+A");
    assert.equal(shortcut(key("KeyY", { key: "z", ctrlKey: true })), "Ctrl+Z");
    // AZERTY: "," is on QWERTY's M position.
    assert.equal(shortcut(key("KeyM", { key: ",", ctrlKey: true })), "Ctrl+Comma");
  });

  it("falls back to the key position when the key types something else", () => {
    assert.equal(shortcut(key("KeyM", { key: "µ", altKey: true }), true), "Alt+M"); // Option+M on macOS
    assert.equal(shortcut(key("KeyM", { key: "ь", ctrlKey: true })), "Ctrl+M"); // Russian layout
    assert.equal(shortcut(key("Digit1", { key: "&", ctrlKey: true })), "Ctrl+1"); // AZERTY digit row
  });

  it("is incomplete while only modifiers are held", () => {
    assert.deepEqual(keyEventToShortcut(key("ShiftLeft", { key: "Shift", shiftKey: true }), false), { kind: "incomplete" });
    assert.deepEqual(keyEventToShortcut(key("ControlRight", { key: "Control", ctrlKey: true }), false), { kind: "incomplete" });
  });

  it("allows function keys and media keys alone", () => {
    assert.equal(shortcut(key("F9")), "F9");
    assert.equal(shortcut(key("F13")), "F13");
    assert.equal(shortcut(key("MediaPlayPause")), "MediaPlayPause");
    assert.equal(shortcut(key("MediaTrackNext")), "MediaNextTrack");
  });

  it("rejects invalid combinations", () => {
    const invalid = (event: KeyEventLike, isMac = false) => keyEventToShortcut(event, isMac).kind === "invalid";
    assert.ok(invalid(key("KeyM")), "letter without modifier");
    assert.ok(invalid(key("KeyM", { shiftKey: true })), "Shift is only a secondary modifier");
    assert.ok(invalid(key("KeyM", { metaKey: true })), "Super key outside macOS");
    assert.ok(invalid(key("KeyM", { ctrlKey: true, altKey: true, shiftKey: true })), "three modifiers");
    assert.ok(invalid(key("Backquote", { key: "`", ctrlKey: true })), "unsupported key");
    assert.ok(invalid(key("MediaStop", { ctrlKey: true })), "modified media key");
  });
});

describe("normaliseShortcut", () => {
  it("ignores case and modifier order", () => {
    assert.equal(normaliseShortcut("Shift+Alt+M", false), normaliseShortcut("alt+shift+m", false));
  });

  it("reads Ctrl as Command on macOS only", () => {
    assert.equal(normaliseShortcut("Ctrl+M", true), normaliseShortcut("Command+M", true));
    assert.notEqual(normaliseShortcut("Ctrl+M", false), normaliseShortcut("Command+M", false));
  });
});

describe("findShortcutConflict", () => {
  const commands = [
    { name: "toggle-mute-active-tab", description: "Active tab", shortcut: "Alt+K" },
    { name: "toggle-mute-all-tabs", description: "All tabs", shortcut: "Alt+Shift+K" },
    { name: "unset", description: "Unset", shortcut: "" },
  ];

  it("finds the other command using the shortcut", () => {
    assert.equal(findShortcutConflict("Shift+Alt+K", "toggle-mute-active-tab", commands, false)?.name, "toggle-mute-all-tabs");
    assert.equal(findShortcutConflict("alt+k", "toggle-mute-all-tabs", commands, false)?.name, "toggle-mute-active-tab");
  });

  it("does not report the command itself, a free shortcut or an empty one", () => {
    assert.equal(findShortcutConflict("Alt+K", "toggle-mute-active-tab", commands, false), undefined);
    assert.equal(findShortcutConflict("Ctrl+M", "toggle-mute-active-tab", commands, false), undefined);
    assert.equal(findShortcutConflict("", "toggle-mute-active-tab", commands, false), undefined);
  });

  it("treats Ctrl and Command as the same on macOS", () => {
    const mac = [{ name: "a", shortcut: "Command+M" }];
    assert.equal(findShortcutConflict("Ctrl+M", "b", mac, true)?.name, "a");
    assert.equal(findShortcutConflict("Ctrl+M", "b", mac, false), undefined);
  });
});

describe("formatShortcut", () => {
  it("uses modifier symbols in macOS order", () => {
    assert.equal(formatShortcut("Command+T", true), "⌘T");
    assert.equal(formatShortcut("Command+Shift+P", true), "⇧⌘P");
    assert.equal(formatShortcut("Shift+MacCtrl+Alt+K", true), "⌃⌥⇧K");
  });

  it("reads Ctrl as Command on macOS", () => {
    assert.equal(formatShortcut("Ctrl+Shift+M", true), "⇧⌘M");
  });

  it("keeps the plus form elsewhere", () => {
    assert.equal(formatShortcut("Ctrl+Shift+M", false), "Ctrl+Shift+M");
    assert.equal(formatShortcut("F5", false), "F5");
  });

  it("shows punctuation and arrows as characters", () => {
    assert.equal(formatShortcut("Alt+Comma", false), "Alt+,");
    assert.equal(formatShortcut("Command+Up", true), "⌘↑");
    assert.equal(formatShortcut("Alt+Space", true), "⌥Space");
  });

  it("returns an empty string for no shortcut", () => {
    assert.equal(formatShortcut("", true), "");
  });
});

describe("formatHeldModifiers", () => {
  const mods = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };

  it("shows held modifiers as symbols on macOS", () => {
    assert.equal(formatHeldModifiers({ ...mods, metaKey: true, shiftKey: true }, true), "⇧⌘");
    assert.equal(formatHeldModifiers(mods, true), "");
  });

  it("shows held modifiers with plus signs elsewhere", () => {
    assert.equal(formatHeldModifiers({ ...mods, ctrlKey: true, shiftKey: true }, false), "Ctrl+Shift+");
  });
});
