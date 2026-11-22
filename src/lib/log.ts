import type { ValueOf } from "./types.ts";

/** What the extension was doing when an error was logged. */
export const LogContext = {
  CreateTabMenu: "create tab menu",
  ShortcutDefault: "shortcut default",
  ShortcutChanged: "shortcut changed",
  ToggleAllTabs: "toggle all tabs",
  RestoreAllTabs: "restore all tabs",
  TabMenuClick: "tab menu click",
  ShowTabMenu: "show tab menu",
  UpdateTabMenu: "update tab menu",
  FollowActiveTab: "follow active tab",
  AutoMute: "auto-mute",
  TabUpdate: "tab update",
  ForgetClosedTab: "forget closed tab",
  ApplyExclusions: "apply exclusions",
  ReadContainerExceptions: "read container exceptions",
  ReadSettings: "read settings, using defaults",
  InitOptions: "init options",
  RenderShortcuts: "render shortcuts",
  RenderLook: "render look",
  RenderTheme: "render theme",
  RenderExclusions: "render exclusions",
  RenderTabAccess: "render tab access",
  RequestTabAccess: "request tab access",
  ShowAutoMuteSettings: "show auto-mute settings",
  RenderSyncSwitch: "render sync switch",
  RenderPopup: "render popup",
  UnmuteTab: "unmute tab",
  MuteTab: "mute tab",
  MuteAllTabs: "mute all tabs",
  SwitchToTab: "switch to tab",
  RefreshBadge: "refresh badge",
  RenderToolbarIcon: "render toolbar icon",
  OpenTabList: "open tab list",
} as const;

export type LogContext = ValueOf<typeof LogContext>;

/** A catch handler that logs an error, labelled with what it was doing. */
export function logError(context: LogContext) {
  return (error: unknown) => console.error(`[muffletabs] ${context}:`, error);
}
