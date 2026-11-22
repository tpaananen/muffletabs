// Loads static/options/options.html into a happy-dom document, and fakes for what the options page
// sections are given, see src/options/deps.ts.
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import type { MessageId } from "../src/lib/messages.ts";
import type { PermissionsApi } from "../src/options/deps.ts";
import type { EventSource, StorageChangeListener, StorageEvents } from "../src/ui/events.ts";
import type { Translate } from "../src/ui/i18n.ts";

export type PageWindow = Window;

const html = readFileSync(new URL("../static/options/options.html", import.meta.url), "utf8");
/** The page's markup, without the script tag: the tests start the sections themselves. */
const body = (/<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "").replace(/<script[\s\S]*?<\/script>/g, "");

/** Puts a fresh options page in the global `document` the section modules use, and returns its window. */
export function loadOptionsPage(): PageWindow {
  const window = new Window({
    settings: { disableJavaScriptFileLoading: true, disableJavaScriptEvaluation: true, disableCSSFileLoading: true },
  });
  window.document.body.innerHTML = body;
  restoreRowTemplates(window);
  globalThis.document = window.document as unknown as Document;
  return window;
}

/**
 * happy-dom drops a <tr> or <tbody> parsed inside a <template>, which browsers keep. Parses each such
 * template again inside a <tbody> or <table>, where happy-dom handles them, and moves the result into the template.
 */
function restoreRowTemplates(window: PageWindow): void {
  for (const [, id, markup] of body.matchAll(/<template id="([^"]+)">([\s\S]*?)<\/template>/g)) {
    const start = markup?.trim() ?? "";
    const parent = start.startsWith("<tbody") ? "table" : start.startsWith("<tr") ? "tbody" : undefined;
    if (!id || !parent) continue;
    const template = window.document.getElementById(id) as unknown as HTMLTemplateElement;
    const rows = window.document.createElement(parent);
    rows.innerHTML = start;
    template.content.replaceChildren(...(rows.childNodes as unknown as Node[]));
  }
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

/** Lets queued promise chains and timers started by event handlers finish. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Shows the message name and its substitutions, so tests can check which text was used without the locale. */
export const fakeT: Translate = (name: MessageId, substitutions?: string | string[]) =>
  substitutions === undefined ? name : `${name}(${[substitutions].flat().join("|")})`;

/** An event whose listeners the test fires. */
export function fakeEvent<Listener extends (...args: never[]) => void>(): EventSource<Listener> & {
  emit(...args: Parameters<Listener>): void;
} {
  const listeners: Listener[] = [];
  return {
    addListener: (listener) => listeners.push(listener),
    emit: (...args) => {
      for (const listener of listeners) listener(...args);
    },
  };
}

export function fakeStorageEvents(): StorageEvents & { emit: (...args: Parameters<StorageChangeListener>) => void } {
  return fakeEvent<StorageChangeListener>();
}

/** Permissions where `request` answers `granted` and grants the permission when it does. */
export function fakePermissions(options: { has?: boolean; granted?: boolean } = {}) {
  const state = { has: options.has ?? true, granted: options.granted ?? true, requests: 0 };
  const onAdded = fakeEvent<() => void>();
  const onRemoved = fakeEvent<() => void>();
  const permissions: PermissionsApi & { state: typeof state; onAdded: typeof onAdded; onRemoved: typeof onRemoved } = {
    state,
    async request() {
      state.requests++;
      if (state.granted) state.has = true;
      return state.granted;
    },
    async contains() {
      return state.has;
    },
    onAdded,
    onRemoved,
  };
  return permissions;
}
