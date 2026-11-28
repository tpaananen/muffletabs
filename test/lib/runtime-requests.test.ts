import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRuntimeMessage, isTabMessage, RuntimeRequest } from "../../src/lib/runtime-requests.ts";

describe("isRuntimeMessage", () => {
  it("accepts a message of the asked type", () => {
    assert.equal(isRuntimeMessage({ type: RuntimeRequest.RestoreAll }, RuntimeRequest.RestoreAll), true);
  });

  it("rejects anything else", () => {
    for (const message of [null, undefined, RuntimeRequest.RestoreAll, 1, {}, { type: "other" }]) {
      assert.equal(isRuntimeMessage(message, RuntimeRequest.RestoreAll), false, String(message));
    }
  });
});

describe("isTabMessage", () => {
  it("accepts a message of the asked type with a tab id", () => {
    assert.equal(isTabMessage({ type: RuntimeRequest.MuteTab, tabId: 3 }, RuntimeRequest.MuteTab), true);
  });

  it("rejects a message without a numeric tab id, or of another type", () => {
    for (const message of [
      { type: RuntimeRequest.MuteTab },
      { type: RuntimeRequest.MuteTab, tabId: "3" },
      { type: RuntimeRequest.MuteAll, tabId: 3 },
    ]) {
      assert.equal(isTabMessage(message, RuntimeRequest.MuteTab), false, JSON.stringify(message));
    }
  });
});
