// The constants name things defined in static/, which the compiler cannot see.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { Command } from "../src/lib/commands.ts";
import { MessageId } from "../src/lib/messages.ts";
import { BOOLEAN_SETTING_KEYS } from "../src/lib/settings.ts";
import { ElementId, RowClass } from "../src/options/elements.ts";
import { PopupElementId, PopupRowClass } from "../src/popup/elements.ts";

const readStatic = (path: string) => readFileSync(new URL(`../static/${path}`, import.meta.url), "utf8");

const manifest = JSON.parse(readStatic("manifest.json")) as { commands: Record<string, unknown> };
const messages = JSON.parse(readStatic("_locales/en/messages.json")) as Record<string, unknown>;
const optionsHtml = readStatic("options/options.html");
const popupHtml = readStatic("popup/popup.html");

const attributeValues = (html: string, attribute: string) =>
  [...html.matchAll(new RegExp(`\\s${attribute}="([^"]*)"`, "g"))].map((m) => m[1] ?? "");

describe("static ids", () => {
  it("Command matches the manifest commands", () => {
    assert.deepEqual(Object.values(Command).sort(), Object.keys(manifest.commands).sort());
  });

  it("every message id exists in messages.json", () => {
    const used = [
      ...Object.values(MessageId),
      ...[...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1] ?? ""),
      ...["data-i18n", "data-i18n-placeholder", "data-i18n-aria-label", "data-i18n-title"].flatMap((a) =>
        [optionsHtml, popupHtml].flatMap((html) => attributeValues(html, a)),
      ),
    ];
    assert.deepEqual(
      used.filter((id) => !(id in messages)),
      [],
    );
  });

  it("every element id and row class exists in options.html", () => {
    const ids = new Set(attributeValues(optionsHtml, "id"));
    const classes = new Set(attributeValues(optionsHtml, "class").flatMap((value) => value.split(/\s+/)));
    assert.deepEqual(
      [...Object.values(ElementId), ...BOOLEAN_SETTING_KEYS].filter((id) => !ids.has(id)),
      [],
    );
    assert.deepEqual(
      Object.values(RowClass).filter((name) => !classes.has(name)),
      [],
    );
  });

  it("every popup element id and row class exists in popup.html", () => {
    const ids = new Set(attributeValues(popupHtml, "id"));
    const classes = new Set(attributeValues(popupHtml, "class").flatMap((value) => value.split(/\s+/)));
    assert.deepEqual(
      Object.values(PopupElementId).filter((id) => !ids.has(id)),
      [],
    );
    assert.deepEqual(
      Object.values(PopupRowClass).filter((name) => !classes.has(name)),
      [],
    );
  });
});
