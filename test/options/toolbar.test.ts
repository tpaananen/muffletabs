import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ElementId } from "../../src/options/elements.ts";
import { initToolbar } from "../../src/options/toolbar.ts";
import { byId, fakePermissions, loadOptionsPage, settle } from "../options-page.ts";

beforeEach(() => {
  loadOptionsPage();
});

async function start(hasTabs: boolean) {
  const permissions = fakePermissions({ has: hasTabs });
  const action = { opened: 0, openPopup: async () => void action.opened++ };
  await initToolbar({ permissions, action });
  return { permissions, action };
}

const icon = () => byId<HTMLButtonElement>(ElementId.ToolbarIcon);

describe("options page: toolbar icon", () => {
  it("opens the toolbar button's list with tab access", async () => {
    const { action } = await start(true);
    assert.equal(icon().disabled, false);
    icon().click();
    assert.equal(action.opened, 1);
  });

  it("opens it from a click on the text beside the icon too, once per click", async () => {
    const { action } = await start(true);
    const text = byId(ElementId.ToolbarExplainer).querySelector("p");
    text?.click();
    icon().click();
    assert.equal(action.opened, 2);
  });

  it("does not open it when a click ends selecting text", async () => {
    const { action } = await start(true);
    const text = byId(ElementId.ToolbarExplainer).querySelector("p") as HTMLElement;
    text.textContent = "Some text";
    document.getSelection()?.selectAllChildren(text);
    text.click();
    assert.equal(action.opened, 0);
  });

  it("does nothing without tab access", async () => {
    const { action } = await start(false);
    assert.equal(icon().disabled, true);
    icon().click();
    byId(ElementId.ToolbarExplainer).querySelector("p")?.click();
    assert.equal(action.opened, 0);
  });

  it("follows the permission when it changes in Add-ons Manager", async () => {
    const { permissions } = await start(false);
    permissions.state.has = true;
    permissions.onAdded.emit();
    await settle();
    assert.equal(icon().disabled, false);

    permissions.state.has = false;
    permissions.onRemoved.emit();
    await settle();
    assert.equal(icon().disabled, true);
  });
});
