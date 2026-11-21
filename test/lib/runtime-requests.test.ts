import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRuntimeMessage, RuntimeRequest } from "../../src/lib/runtime-requests.ts";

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
