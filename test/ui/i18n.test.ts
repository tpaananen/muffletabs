import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { MessageId } from "../../src/lib/messages.ts";
import { createI18n, type GetMessage } from "../../src/ui/i18n.ts";

/** Texts the fake locale knows; any other name has none, as getMessage answers "" for. */
const Known = MessageId.ActionTitleMute;
const WithCodes = MessageId.ActionTitleList;
const Unknown = MessageId.SaveFailed;
const texts: Partial<Record<MessageId, string>> = { [Known]: "Hello", [WithCodes]: "Use $1 or $2." };

/** Replaces `$1`, `$2` with the substitutions, as browser.i18n does. */
const getMessage: GetMessage = (name, substitutions) => {
  const subs = [substitutions ?? []].flat();
  return (texts[name as MessageId] ?? "").replace(/\$(\d)/g, (_, n: string) => subs[Number(n) - 1] ?? "");
};

beforeEach(() => {
  globalThis.document = new Window().document as unknown as Document;
});

function render(markup: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = markup;
  createI18n(getMessage).localize(root);
  return root;
}

describe("i18n", () => {
  it("t returns the text, and the name when there is none", () => {
    const { t } = createI18n(getMessage);
    assert.equal(t(Known), "Hello");
    assert.equal(t(Unknown), Unknown);
  });

  it("t passes substitutions on", () => {
    assert.equal(createI18n(getMessage).t(WithCodes, ["a", "b"]), "Use a or b.");
  });

  it("fills text, placeholder, aria-label and title", () => {
    const root = render(
      `<p data-i18n="${Known}">x</p><input data-i18n-placeholder="${Known}">` +
        `<button data-i18n-aria-label="${Known}"></button><span data-i18n-title="${Known}"></span>`,
    );
    assert.equal(root.querySelector("p")?.textContent, "Hello");
    assert.equal(root.querySelector("input")?.getAttribute("placeholder"), "Hello");
    assert.equal(root.querySelector("button")?.getAttribute("aria-label"), "Hello");
    assert.equal(root.querySelector("span")?.title, "Hello");
  });

  it("shows data-i18n-code substitutions as <code>, in their places", () => {
    const root = render(`<p data-i18n="${WithCodes}" data-i18n-code="Ctrl|Alt"></p>`);
    assert.deepEqual(
      [...(root.querySelector("p")?.childNodes ?? [])].map((node) => [node.nodeName, node.textContent]),
      [
        ["#text", "Use "],
        ["CODE", "Ctrl"],
        ["#text", " or "],
        ["CODE", "Alt"],
        ["#text", "."],
      ],
    );
  });

  it("shows the name of a text the locale lacks", () => {
    const root = render(`<p data-i18n="${Unknown}"></p>`);
    assert.equal(root.querySelector("p")?.textContent, Unknown);
  });

  it("fills texts inside templates", () => {
    const root = render(`<template><p data-i18n="${Known}"></p></template>`);
    const template = root.querySelector("template") as HTMLTemplateElement;
    assert.equal(template.content.querySelector("p")?.textContent, "Hello");
  });
});
