import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { byId, errorMessage, select, showError } from "../../src/ui/dom.ts";

beforeEach(() => {
  const window = new Window();
  window.document.body.innerHTML = `<p id="known" class="note" hidden></p>`;
  globalThis.document = window.document as unknown as Document;
});

describe("dom helpers", () => {
  it("byId finds an element, and throws naming a missing one", () => {
    assert.equal(byId("known").className, "note");
    assert.throws(() => byId("missing"), /Missing element #missing/);
  });

  it("select finds an element, and throws naming a missing one", () => {
    assert.equal(select(document, ".note").id, "known");
    assert.throws(() => select(document, ".missing"), /Missing element \.missing/);
  });

  it("errorMessage reads an Error's message and stringifies anything else", () => {
    assert.equal(errorMessage(new Error("quota")), "quota");
    assert.equal(errorMessage("plain"), "plain");
    assert.equal(errorMessage(42), "42");
  });

  it("showError shows the message", () => {
    const element = byId("known");
    showError(element, "failed");
    assert.equal(element.textContent, "failed");
    assert.equal(element.hidden, false);
  });
});
