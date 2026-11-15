/** Keyboard command names; they must match the `commands` keys in static/manifest.json. */
export const Command = {
  ToggleActiveTab: "toggle-mute-active-tab",
  ToggleAllTabs: "toggle-mute-all-tabs",
} as const;

export type Command = (typeof Command)[keyof typeof Command];
