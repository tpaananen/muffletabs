import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LOOK_KEY, Look, lookForAutomatic, readLook, resolveLook, saveLook } from "../src/lib/appearance.ts";
import { fakeStorage } from "./fakes.ts";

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

describe("lookForAutomatic", () => {
  it("saves Automatic when turned on", () => {
    assert.equal(lookForAutomatic(true, "156.0"), Look.Auto);
    assert.equal(lookForAutomatic(true, "160.0.1"), Look.Auto);
  });

  it("keeps the look Automatic picked when turned off", () => {
    assert.equal(lookForAutomatic(false, "160.0.1"), Look.Nova);
    assert.equal(lookForAutomatic(false, "156.0"), Look.Classic);
  });

  it("turning Automatic off and on again round-trips through storage", async () => {
    const storage = fakeStorage();
    await saveLook(storage, lookForAutomatic(false, "160.0.1"));
    assert.equal(await readLook(storage), Look.Nova);
    await saveLook(storage, lookForAutomatic(true, "160.0.1"));
    assert.equal(await readLook(storage), Look.Auto);
  });
});
