import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MUTED_TABS_POPUP, refreshBadge } from "../../src/lib/badge.ts";
import { TrackedList } from "../../src/lib/tracked-tabs.ts";
import { fakeAction, fakeStorage, fakeTabsPermission } from "../fakes.ts";

function setup(tracked: number[], hasTabs = false) {
  const action = fakeAction();
  const deps = {
    action,
    permissions: fakeTabsPermission(hasTabs),
    session: fakeStorage({ [TrackedList.GloballyMuted]: tracked }),
    getMessage: (name: string, substitutions?: string | string[]) => [name, substitutions].flat().filter(Boolean).join(":"),
  };
  return { state: action.state, deps };
}

describe("refreshBadge", () => {
  it("shows the number of tabs mute all will restore", async () => {
    const { state, deps } = setup([4, 5]);
    await refreshBadge(deps);
    assert.equal(state.text, "2");
    assert.equal(state.title, "actionTitleRestore:2");
  });

  it("is empty when mute all is not active", async () => {
    const { state, deps } = setup([]);
    await refreshBadge(deps);
    assert.equal(state.text, "");
    assert.equal(state.title, "actionTitleMute");
  });

  it("lists the muted tabs on click when their titles are readable", async () => {
    const { state, deps } = setup([4, 5], true);
    await refreshBadge(deps);
    assert.equal(state.popup, MUTED_TABS_POPUP);
    assert.equal(state.title, "actionTitleList:2");
  });

  it("restores them all on click without the tabs permission", async () => {
    const { state, deps } = setup([4, 5], false);
    await refreshBadge(deps);
    assert.equal(state.popup, "");
  });

  it("lists the unmuted tabs on click when mute all is not active and titles are readable", async () => {
    const { state, deps } = setup([4], true);
    await refreshBadge(deps);
    deps.session.data[TrackedList.GloballyMuted] = [];
    await refreshBadge(deps);
    assert.equal(state.popup, MUTED_TABS_POPUP);
    assert.equal(state.text, "");
    assert.equal(state.title, "actionTitleListUnmuted");
  });

  it("mutes all on click when mute all is not active, without the tabs permission", async () => {
    const { state, deps } = setup([], false);
    await refreshBadge(deps);
    assert.equal(state.popup, "");
    assert.equal(state.title, "actionTitleMute");
  });
});
