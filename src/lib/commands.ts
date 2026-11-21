import type { ValueOf } from "./types.ts";

/** Keyboard command names; they must match the `commands` keys in static/manifest.json. */
export const Command = {
  ToggleActiveTab: "toggle-mute-active-tab",
  ToggleAllTabs: "toggle-mute-all-tabs",
} as const;

export type Command = ValueOf<typeof Command>;
