import type { ValueOf } from "./types.ts";

export interface RuntimeMessage {
  type: RuntimeRequest;
}

/** A request about one tab, such as RuntimeRequest.MuteTab. */
export interface TabMessage extends RuntimeMessage {
  tabId: number;
}

/** Messages extension pages send to the background script with runtime.sendMessage(). */
export const RuntimeRequest = {
  /** The popup's "Unmute all", see restoreAllTabs(). */
  RestoreAll: "restore-all",
  /** The popup's "Mute all unmuted tabs", see muteAllTabs(). */
  MuteAll: "mute-all",
  /** The popup's Mute button for a tab that is not tracked yet, see muteOneTab(). Carries `tabId`. */
  MuteTab: "mute-tab",
} as const;

export type RuntimeRequest = ValueOf<typeof RuntimeRequest>;

export function isRuntimeMessage(message: unknown, type: RuntimeRequest): message is RuntimeMessage {
  return typeof message === "object" && message !== null && (message as { type?: unknown }).type === type;
}

/** Like isRuntimeMessage(), for a request that names a tab. */
export function isTabMessage(message: unknown, type: RuntimeRequest): message is TabMessage {
  return isRuntimeMessage(message, type) && typeof (message as { tabId?: unknown }).tabId === "number";
}
