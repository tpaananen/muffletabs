import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { MessageId } from "../src/lib/messages.ts";
import { ElementId, RowClass } from "../src/options/elements.ts";
import { initExclusions } from "../src/options/exclusions.ts";
import { fakeStorage } from "./fakes.ts";
import { byId, fakePermissions, fakeStorageEvents, fakeT, loadOptionsPage, type PageWindow, settle } from "./options-page.ts";

let window: PageWindow;

beforeEach(() => {
  window = loadOptionsPage();
});

async function start(stored: string[] = [], permissionOptions?: Parameters<typeof fakePermissions>[0]) {
  const settings = fakeStorage({ autoMuteExclusions: stored });
  const permissions = fakePermissions(permissionOptions);
  const onStorageChanged = fakeStorageEvents();
  await initExclusions({ settings, permissions, onStorageChanged, t: fakeT });
  return { settings, permissions, onStorageChanged };
}

const shownPatterns = () => [...byId(ElementId.ExclusionList).querySelectorAll(`.${RowClass.Pattern}`)].map((cell) => cell.textContent);

const removeButtons = () => [...byId(ElementId.ExclusionList).querySelectorAll<HTMLButtonElement>(`.${RowClass.Remove}`)];

async function submit(value: string): Promise<void> {
  const input = byId<HTMLInputElement>(ElementId.ExclusionInput);
  input.value = value;
  input.dispatchEvent(new window.Event("input") as unknown as Event);
  byId(ElementId.ExclusionForm).dispatchEvent(new window.Event("submit", { cancelable: true }) as unknown as Event);
  await settle();
}

const click = async (element: HTMLElement) => {
  element.click();
  await settle();
};

describe("options page: exceptions", () => {
  it("lists the stored websites A to Z, each with a remove button named after it", async () => {
    await start(["b.example", "a.example"]);
    assert.deepEqual(shownPatterns(), ["a.example", "b.example"]);
    assert.deepEqual(
      removeButtons().map((button) => button.getAttribute("aria-label")),
      [`${MessageId.ExclusionRemoveLabel}(a.example)`, `${MessageId.ExclusionRemoveLabel}(b.example)`],
    );
    assert.equal(byId(ElementId.ExclusionsEmpty).hidden, true);
    assert.equal(byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll).disabled, false);
  });

  it("shows the empty note and disables Remove all without websites", async () => {
    await start();
    assert.deepEqual(shownPatterns(), []);
    assert.equal(byId(ElementId.ExclusionsEmpty).hidden, false);
    assert.equal(byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll).disabled, true);
  });

  it("shows an internationalised website in Unicode, with its stored form in a note", async () => {
    await start(["xn--bcher-kva.example"]);
    assert.deepEqual(shownPatterns(), ["bücher.example"]);
    const note = byId(ElementId.ExclusionList).querySelector<HTMLElement>(`.${RowClass.IdnNote}`);
    assert.equal(note?.hidden, false);
    assert.equal(note?.title, `${MessageId.ExclusionIdnNote}(xn--bcher-kva.example)`);
  });

  describe("internationalised domain toggle", () => {
    const toggles = () => [...byId(ElementId.ExclusionList).querySelectorAll<HTMLButtonElement>(`.${RowClass.PatternToggle}`)];
    const removeLabels = () => removeButtons().map((button) => button.getAttribute("aria-label"));

    it("is offered only for internationalised domains", async () => {
      await start(["a.example", "xn--bcher-kva.example"]);
      const [toggle, ...rest] = toggles();
      assert.equal(rest.length, 0);
      assert.equal(toggle?.hidden, false);
      assert.equal(toggle?.textContent, "bücher.example");
      assert.equal(toggle?.getAttribute("aria-pressed"), "false");
      assert.equal(toggle?.title, MessageId.ExclusionShowAscii);
    });

    it("switches between Unicode and the ASCII form on click", async () => {
      await start(["xn--bcher-kva.example"]);
      const [toggle] = toggles();
      assert.ok(toggle);
      await click(toggle);
      assert.deepEqual(shownPatterns(), ["xn--bcher-kva.example"]);
      assert.equal(toggle.getAttribute("aria-pressed"), "true");
      assert.equal(toggle.title, MessageId.ExclusionShowUnicode);
      await click(toggle);
      assert.deepEqual(shownPatterns(), ["bücher.example"]);
      assert.equal(toggle.getAttribute("aria-pressed"), "false");
    });

    it("keeps each row in place, also after a re-render", async () => {
      await start(["xn--bcher-kva.example", "c.example", "a.example"]);
      const before = removeLabels();
      const [toggle] = toggles();
      assert.ok(toggle);
      await click(toggle);
      assert.deepEqual(removeLabels(), before);
      assert.deepEqual(shownPatterns(), ["a.example", "xn--bcher-kva.example", "c.example"]);
      await submit("b.example");
      assert.deepEqual(shownPatterns(), ["a.example", "b.example", "xn--bcher-kva.example", "c.example"]);
      assert.equal(toggles()[0]?.getAttribute("aria-pressed"), "true");
    });
  });

  it("enables Add only while the field has text", async () => {
    await start();
    const add = byId<HTMLButtonElement>(ElementId.ExclusionAdd);
    assert.equal(add.disabled, true);
    const input = byId<HTMLInputElement>(ElementId.ExclusionInput);
    input.value = "example.com";
    input.dispatchEvent(new window.Event("input") as unknown as Event);
    assert.equal(add.disabled, false);
    await click(byId(ElementId.ExclusionClear));
    assert.equal(input.value, "");
    assert.equal(add.disabled, true);
  });

  it("adds a website in its normalised form and empties the field", async () => {
    const { settings } = await start(["b.example"]);
    await submit("https://WWW.Example.com/path");
    assert.deepEqual(settings.data.autoMuteExclusions, ["b.example", "example.com"]);
    assert.deepEqual(shownPatterns(), ["b.example", "example.com"]);
    assert.equal(byId<HTMLInputElement>(ElementId.ExclusionInput).value, "");
    assert.equal(byId(ElementId.ExclusionError).hidden, true);
  });

  it("does not add a website twice", async () => {
    const { settings } = await start(["example.com"]);
    await submit("www.example.com");
    assert.deepEqual(settings.data.autoMuteExclusions, ["example.com"]);
  });

  it("explains invalid input without asking for the permission or saving", async () => {
    const { settings, permissions } = await start();
    await submit("*.");
    assert.equal(byId(ElementId.ExclusionError).hidden, false);
    assert.equal(permissions.state.requests, 0);
    assert.deepEqual(settings.data.autoMuteExclusions, []);
  });

  it("does not save when tab access is refused", async () => {
    const { settings } = await start([], { has: false, granted: false });
    await submit("example.com");
    assert.equal(byId(ElementId.ExclusionError).textContent, MessageId.PermissionDenied);
    assert.deepEqual(settings.data.autoMuteExclusions, []);
    assert.equal(byId<HTMLInputElement>(ElementId.ExclusionInput).value, "example.com");
  });

  it("removes one website with its button", async () => {
    const { settings } = await start(["a.example", "b.example"]);
    const [first] = removeButtons();
    assert.ok(first);
    await click(first);
    assert.deepEqual(settings.data.autoMuteExclusions, ["b.example"]);
    assert.deepEqual(shownPatterns(), ["b.example"]);
  });

  it("toggles the order with the Website header", async () => {
    await start(["a.example", "c.example", "b.example"]);
    await click(byId(ElementId.ExclusionSort));
    assert.deepEqual(shownPatterns(), ["c.example", "b.example", "a.example"]);
    assert.equal(byId(ElementId.ExclusionSortHeader).getAttribute("aria-sort"), "descending");
    await click(byId(ElementId.ExclusionSort));
    assert.deepEqual(shownPatterns(), ["a.example", "b.example", "c.example"]);
    assert.equal(byId(ElementId.ExclusionSortHeader).getAttribute("aria-sort"), "ascending");
  });

  describe("Remove all", () => {
    it("asks first, focusing the harmless answer, and No keeps the list", async () => {
      const { settings } = await start(["a.example"]);
      await click(byId(ElementId.ExclusionsRemoveAll));
      assert.equal(byId(ElementId.ExclusionsRemoveAllConfirm).hidden, false);
      assert.equal(byId(ElementId.ExclusionsRemoveAll).hidden, true);
      assert.equal(document.activeElement, byId(ElementId.ExclusionsRemoveAllNo));

      await click(byId(ElementId.ExclusionsRemoveAllNo));
      assert.equal(byId(ElementId.ExclusionsRemoveAllConfirm).hidden, true);
      assert.equal(document.activeElement, byId(ElementId.ExclusionsRemoveAll));
      assert.deepEqual(settings.data.autoMuteExclusions, ["a.example"]);
    });

    it("closes the question with Escape", async () => {
      await start(["a.example"]);
      await click(byId(ElementId.ExclusionsRemoveAll));
      byId(ElementId.ExclusionsRemoveAllConfirm).dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }) as unknown as Event,
      );
      assert.equal(byId(ElementId.ExclusionsRemoveAllConfirm).hidden, true);
      assert.equal(byId(ElementId.ExclusionsRemoveAll).hidden, false);
    });

    it("Yes empties the list and returns focus to the field", async () => {
      const { settings } = await start(["a.example", "b.example"]);
      await click(byId(ElementId.ExclusionsRemoveAll));
      await click(byId(ElementId.ExclusionsRemoveAllYes));
      assert.deepEqual(settings.data.autoMuteExclusions, []);
      assert.deepEqual(shownPatterns(), []);
      assert.equal(byId(ElementId.ExclusionsRemoveAllConfirm).hidden, true);
      assert.equal(document.activeElement, byId(ElementId.ExclusionInput));
    });
  });

  it("follows a change made in another options page", async () => {
    const { settings, onStorageChanged } = await start(["a.example"]);
    await settings.set({ autoMuteExclusions: ["a.example", "z.example"] });
    onStorageChanged.emit({ autoMuteExclusions: { newValue: ["a.example", "z.example"] } }, "sync");
    await settle();
    assert.deepEqual(shownPatterns(), ["a.example", "z.example"]);
  });

  it("ignores changes in other storage areas", async () => {
    const { settings, onStorageChanged } = await start(["a.example"]);
    await settings.set({ autoMuteExclusions: ["z.example"] });
    onStorageChanged.emit({ autoMuteExclusions: { newValue: ["z.example"] } }, "local");
    await settle();
    assert.deepEqual(shownPatterns(), ["a.example"]);
  });

  describe("tab access", () => {
    it("points out missing tab access while there are exceptions", async () => {
      await start(["a.example"], { has: false });
      assert.equal(byId(ElementId.ExclusionsAccessNote).hidden, false);
      assert.equal(byId(ElementId.TabAccess).hidden, false);
    });

    it("stays quiet with tab access, or without exceptions", async () => {
      await start(["a.example"], { has: true });
      assert.equal(byId(ElementId.TabAccess).hidden, true);
      loadOptionsPage();
      await start([], { has: false });
      assert.equal(byId(ElementId.TabAccess).hidden, true);
    });
  });
});
