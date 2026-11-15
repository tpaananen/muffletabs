// The constants name things defined in static/, which the compiler cannot see.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { Command } from "../src/lib/commands.ts";
import { MessageId } from "../src/lib/messages.ts";
import { BOOLEAN_SETTING_KEYS } from "../src/lib/settings.ts";
import { ACCESS_LINK_CLASS, ElementId, RowClass } from "../src/options/elements.ts";

const readStatic = (path: string) => readFileSync(new URL(`../static/${path}`, import.meta.url), "utf8");

const manifest = JSON.parse(readStatic("manifest.json")) as { commands: Record<string, unknown> };
const messages = JSON.parse(readStatic("_locales/en/messages.json")) as Record<string, unknown>;
const optionsHtml = readStatic("options/options.html");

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
      ...["data-i18n", "data-i18n-placeholder", "data-i18n-aria-label", "data-i18n-title"].flatMap((a) => attributeValues(optionsHtml, a)),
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
      [...Object.values(RowClass), ACCESS_LINK_CLASS].filter((name) => !classes.has(name)),
      [],
    );
  });
});
