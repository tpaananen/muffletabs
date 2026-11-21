import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ElementId } from "../../src/options/elements.ts";
import { initTabAccess } from "../../src/options/tab-access.ts";
import { ascii, fakeStorage } from "../fakes.ts";
import { byId, fakePermissions, loadOptionsPage, settle } from "../options-page.ts";

beforeEach(() => {
  loadOptionsPage();
});

function start(permissionOptions: Parameters<typeof fakePermissions>[0]) {
  const settings = fakeStorage({ autoMuteExclusions: ascii("a.example") });
  const permissions = fakePermissions(permissionOptions);
  initTabAccess({ settings, permissions });
  // The exceptions section renders the section first; start from it shown, as it would be.
  byId(ElementId.TabAccess).hidden = false;
  byId(ElementId.ExclusionsAccessNote).hidden = false;
  return { permissions };
}

describe("options page: tab access", () => {
  it("asks for tab access with the button and hides the section once granted", async () => {
    const { permissions } = start({ has: false, granted: true });
    byId(ElementId.GrantPermission).click();
    await settle();
    assert.equal(permissions.state.requests, 1);
    assert.equal(byId(ElementId.TabAccess).hidden, true);
    assert.equal(byId(ElementId.ExclusionsAccessNote).hidden, true);
  });

  it("keeps the section when access is refused", async () => {
    start({ has: false, granted: false });
    byId(ElementId.GrantPermission).click();
    await settle();
    assert.equal(byId(ElementId.TabAccess).hidden, false);
  });

  it("follows the permission when it changes in Add-ons Manager", async () => {
    const { permissions } = start({ has: false });
    permissions.state.has = true;
    permissions.onAdded.emit();
    await settle();
    assert.equal(byId(ElementId.TabAccess).hidden, true);

    permissions.state.has = false;
    permissions.onRemoved.emit();
    await settle();
    assert.equal(byId(ElementId.TabAccess).hidden, false);
  });
});
