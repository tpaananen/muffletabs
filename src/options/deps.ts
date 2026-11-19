/**
 * What the options page sections are given instead of reaching for browser.* globals, so tests can pass
 * fakes. Each interface is the small part of a browser API a section uses, shaped so the real API fits it;
 * options.ts builds the real ones.
 */
import type { MessageId } from "../lib/messages.ts";
import type { RemovableStorageArea, StorageArea } from "../lib/settings.ts";
import type { ShortcutToggleDeps } from "../lib/shortcut-toggle.ts";

/** The addListener() half of a browser event. */
export interface EventSource<Listener> {
  addListener(listener: Listener): void;
}

export type StorageChangeListener = (changes: Record<string, browser.storage.StorageChange>, areaName: string) => void;
export type StorageEvents = EventSource<StorageChangeListener>;

/** Translates a text the code names; see i18n.ts. */
export type Translate = (name: MessageId, substitutions?: string | string[]) => string;

export interface PermissionsApi {
  request(permissions: browser.permissions.Permissions): Promise<boolean>;
  contains(permissions: browser.permissions.Permissions): Promise<boolean>;
  onAdded: EventSource<() => void>;
  onRemoved: EventSource<() => void>;
}

/** For the tab access section, also used by the exceptions table. */
export interface TabAccessDeps {
  settings: StorageArea;
  permissions: PermissionsApi;
}

export interface AutoMuteDeps {
  settings: StorageArea;
  onStorageChanged: StorageEvents;
  permissions: Pick<PermissionsApi, "request">;
  extension: { isAllowedIncognitoAccess(): Promise<boolean> };
  t: Translate;
}

export interface ExclusionsDeps extends TabAccessDeps {
  /** Where the container exceptions live (storage.local), see container-exclusions.ts. */
  local: StorageArea;
  onStorageChanged: StorageEvents;
  t: Translate;
}

/** Where the last shown look is remembered; a getter because reaching localStorage itself can throw. */
export type LookCache = () => Pick<Storage, "getItem" | "setItem">;

export interface LookDeps {
  /** The settings storage, see settings-storage.ts. */
  look: StorageArea;
  onStorageChanged: StorageEvents;
  runtime: { getBrowserInfo(): Promise<{ version: string }> };
  cache: LookCache;
  t: Translate;
}

export interface SyncDeps {
  local: RemovableStorageArea;
  sync: RemovableStorageArea;
  onStorageChanged: StorageEvents;
  t: Translate;
}

export interface ShortcutsDeps extends ShortcutToggleDeps {
  commands: ShortcutToggleDeps["commands"] & {
    reset(name: string): Promise<void>;
    onChanged: EventSource<() => void>;
  };
  /** The manifest's `commands`, for the suggested shortcuts commands.reset() restores. */
  runtime: { getManifest(): { commands?: unknown } };
  onStorageChanged: StorageEvents;
  t: Translate;
}
