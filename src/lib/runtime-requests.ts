import type { ValueOf } from "./types.ts";

/** Messages extension pages send to the background script with runtime.sendMessage(). */
export const RuntimeRequest = {
  /** The popup's "Unmute all", see restoreAllTabs(). */
  RestoreAll: "restore-all",
} as const;

export type RuntimeRequest = ValueOf<typeof RuntimeRequest>;

export interface RuntimeMessage {
  type: RuntimeRequest;
}

export function isRuntimeMessage(message: unknown, type: RuntimeRequest): message is RuntimeMessage {
  return typeof message === "object" && message !== null && (message as { type?: unknown }).type === type;
}
