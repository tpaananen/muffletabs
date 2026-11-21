import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shortenMiddle } from "../../src/lib/shorten.ts";

describe("shortenMiddle", () => {
  it("leaves text that fits alone", () => {
    assert.equal(shortenMiddle("example.com", 11), "example.com");
    assert.equal(shortenMiddle("", 5), "");
  });

  it("cuts out the middle, keeping a little more of the end", () => {
    assert.equal(shortenMiddle("abcdefghijklmnop.example.com", 12), "abcde…le.com");
    assert.equal(shortenMiddle("abcdefghijklmnop.example.com", 12).length, 12);
  });
});
