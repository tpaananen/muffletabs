import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isTheme,
  LOOK_KEY,
  Look,
  readLook,
  readTheme,
  resolveLook,
  saveLook,
  saveTheme,
  THEME_KEY,
  Theme,
} from "../../src/lib/appearance.ts";
import { fakeStorage } from "../fakes.ts";

describe("resolveLook", () => {
  it("picks Classic before Firefox 157 and Nova from it on", () => {
    assert.equal(resolveLook(Look.Auto, "156.0.1"), Look.Classic);
    assert.equal(resolveLook(Look.Auto, "157.0"), Look.Nova);
    assert.equal(resolveLook(Look.Auto, "160.0a1"), Look.Nova);
  });

  it("falls back to Classic for an unreadable version", () => {
    assert.equal(resolveLook(Look.Auto, ""), Look.Classic);
    assert.equal(resolveLook(Look.Auto, "nightly"), Look.Classic);
  });

  it("keeps a chosen look whatever the version", () => {
    assert.equal(resolveLook(Look.Classic, "160.0"), Look.Classic);
    assert.equal(resolveLook(Look.Nova, "153.0"), Look.Nova);
  });
});

describe("readLook", () => {
  it("is Automatic when nothing is stored", async () => {
    assert.equal(await readLook(fakeStorage()), Look.Auto);
  });

  it("ignores a malformed value", async () => {
    assert.equal(await readLook(fakeStorage({ [LOOK_KEY]: "dark" })), Look.Auto);
    assert.equal(await readLook(fakeStorage({ [LOOK_KEY]: true })), Look.Auto);
  });

  it("reads a stored look", async () => {
    assert.equal(await readLook(fakeStorage({ [LOOK_KEY]: Look.Nova })), Look.Nova);
  });
});

describe("saveLook", () => {
  it("stores only the look, and reads each one back", async () => {
    for (const look of Object.values(Look)) {
      const storage = fakeStorage();
      await saveLook(storage, look);
      assert.deepEqual(storage.data, { [LOOK_KEY]: look });
      assert.equal(await readLook(storage), look);
    }
  });

  it("replaces an earlier choice", async () => {
    const storage = fakeStorage({ [LOOK_KEY]: Look.Classic });
    await saveLook(storage, Look.Auto);
    assert.equal(await readLook(storage), Look.Auto);
  });
});

describe("theme", () => {
  it("knows the three themes and nothing else", () => {
    for (const theme of Object.values(Theme)) assert.equal(isTheme(theme), true);
    assert.equal(isTheme("nova"), false);
    assert.equal(isTheme(null), false);
  });

  it("is Automatic when nothing or something malformed is stored", async () => {
    assert.equal(await readTheme(fakeStorage()), Theme.Auto);
    assert.equal(await readTheme(fakeStorage({ [THEME_KEY]: "sepia" })), Theme.Auto);
    assert.equal(await readTheme(fakeStorage({ [THEME_KEY]: 1 })), Theme.Auto);
  });

  it("stores only the theme, and reads each one back", async () => {
    for (const theme of Object.values(Theme)) {
      const storage = fakeStorage({ [LOOK_KEY]: Look.Nova });
      await saveTheme(storage, theme);
      assert.deepEqual(storage.data, { [LOOK_KEY]: Look.Nova, [THEME_KEY]: theme });
      assert.equal(await readTheme(storage), theme);
    }
  });
});
