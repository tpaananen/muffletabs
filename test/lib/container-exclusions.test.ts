import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addContainerExclusion,
  CONTAINER_EXCLUSIONS_KEY,
  ContainerMenuItem,
  clearContainerExclusions,
  containerExclusionsChanged,
  containerMenuItem,
  containerNumber,
  getContainerExclusions,
  isContainerId,
  removeContainerExclusion,
  sortContainers,
} from "../../src/lib/container-exclusions.ts";
import { SortDirection } from "../../src/lib/exclusions.ts";
import { DEFAULT_SETTINGS } from "../../src/lib/settings.ts";
import { fakeStorage } from "../fakes.ts";

const stored = (ids: unknown) => fakeStorage({ [CONTAINER_EXCLUSIONS_KEY]: ids });

describe("isContainerId", () => {
  it("accepts container cookie store ids only", () => {
    for (const id of ["firefox-container-1", "firefox-container-42"]) assert.equal(isContainerId(id), true, id);
    for (const id of [
      "firefox-default",
      "firefox-private",
      "firefox-container-0",
      "firefox-container-",
      "firefox-container-1a",
      3,
      undefined,
    ]) {
      assert.equal(isContainerId(id), false, String(id));
    }
  });

  it("gives the container's number", () => {
    assert.equal(containerNumber("firefox-container-12"), "12");
  });
});

describe("getContainerExclusions", () => {
  it("is empty when nothing is stored, or the list is malformed", async () => {
    assert.deepEqual(await getContainerExclusions(fakeStorage()), []);
    assert.deepEqual(await getContainerExclusions(stored("firefox-container-1")), []);
  });

  it("drops what is not a container id, and duplicates", async () => {
    const ids = ["firefox-container-2", "firefox-default", 7, "firefox-container-2", "firefox-container-1"];
    assert.deepEqual(await getContainerExclusions(stored(ids)), ["firefox-container-2", "firefox-container-1"]);
  });
});

describe("editing container exceptions", () => {
  it("adds a container once, and never a store that is not a container", async () => {
    const local = fakeStorage();
    await addContainerExclusion(local, "firefox-container-3");
    await addContainerExclusion(local, "firefox-container-3");
    await addContainerExclusion(local, "firefox-default");
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], ["firefox-container-3"]);
  });

  it("removes a container, and writes nothing when it is not listed", async () => {
    const local = stored(["firefox-container-1", "firefox-container-2"]);
    await removeContainerExclusion(local, "firefox-container-1");
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], ["firefox-container-2"]);

    const empty = fakeStorage();
    await removeContainerExclusion(empty, "firefox-container-1");
    assert.deepEqual(empty.data, {});
  });

  it("clears the list", async () => {
    const local = stored(["firefox-container-1"]);
    await clearContainerExclusions(local);
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], []);
  });
});

describe("sortContainers", () => {
  it("sorts by number, in either direction", () => {
    const ids = ["firefox-container-10", "firefox-container-2", "firefox-container-1"];
    assert.deepEqual(sortContainers(ids, SortDirection.Ascending), ["firefox-container-1", "firefox-container-2", "firefox-container-10"]);
    assert.deepEqual(sortContainers(ids, SortDirection.Descending), ["firefox-container-10", "firefox-container-2", "firefox-container-1"]);
  });
});

describe("containerMenuItem", () => {
  const listed = ["firefox-container-1"];

  it("offers to allow an unlisted container and to mute a listed one again", () => {
    assert.equal(containerMenuItem("firefox-container-2", listed, DEFAULT_SETTINGS), ContainerMenuItem.Allow);
    assert.equal(containerMenuItem("firefox-container-1", listed, DEFAULT_SETTINGS), ContainerMenuItem.Mute);
  });

  it("offers nothing outside containers", () => {
    for (const id of [undefined, "firefox-default", "firefox-private"]) {
      assert.equal(containerMenuItem(id, listed, DEFAULT_SETTINGS), ContainerMenuItem.None, String(id));
    }
  });

  it("offers nothing while the tab menu setting is off", () => {
    assert.equal(containerMenuItem("firefox-container-1", listed, { ...DEFAULT_SETTINGS, tabMenu: false }), ContainerMenuItem.None);
    assert.equal(containerMenuItem("firefox-container-2", listed, { ...DEFAULT_SETTINGS, tabMenu: false }), ContainerMenuItem.None);
  });

  it("offers nothing while auto-mute is off in normal windows", () => {
    assert.equal(containerMenuItem("firefox-container-2", listed, { ...DEFAULT_SETTINGS, autoMuteNormal: false }), ContainerMenuItem.None);
  });
});

describe("containerExclusionsChanged", () => {
  it("sees a change of the list in storage.local", () => {
    assert.equal(containerExclusionsChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "local"), true);
  });

  it("ignores other storages and keys", () => {
    assert.equal(containerExclusionsChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "sync"), false);
    assert.equal(containerExclusionsChanged({ other: {} }, "local"), false);
  });
});
