import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keyEventToShortcut, type KeyEventLike } from "../src/lib/shortcut.ts";

function key(code: string, mods: Partial<Omit<KeyEventLike, "code">> = {}): KeyEventLike {
  return { code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods };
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
    assert.equal(shortcut(key("Comma", { ctrlKey: true })), "Ctrl+Comma");
  });

  it("uses Command and MacCtrl on macOS", () => {
    assert.equal(shortcut(key("KeyM", { metaKey: true }), true), "Command+M");
    assert.equal(shortcut(key("KeyM", { ctrlKey: true, shiftKey: true }), true), "MacCtrl+Shift+M");
  });

  it("is incomplete while only modifiers are held", () => {
    assert.deepEqual(keyEventToShortcut(key("ShiftLeft", { shiftKey: true }), false), { kind: "incomplete" });
    assert.deepEqual(keyEventToShortcut(key("ControlRight", { ctrlKey: true }), false), { kind: "incomplete" });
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
    assert.ok(invalid(key("Backquote", { ctrlKey: true })), "unsupported key");
    assert.ok(invalid(key("MediaStop", { ctrlKey: true })), "modified media key");
  });
});
