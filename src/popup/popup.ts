/**
 * Entry point of the toolbar button's popup, and the only place it reaches for browser.*: the list is given
 * what it needs, see muted-list.ts.
 */
import { LogContext, logError } from "../lib/log.ts";
import { RuntimeRequest } from "../lib/runtime-requests.ts";
import { createI18n } from "../options/i18n.ts";
import { initMutedList } from "./muted-list.ts";

const { t, localize } = createI18n((name, substitutions) => browser.i18n.getMessage(name, substitutions));
localize(document);

initMutedList({
  session: browser.storage.session,
  onStorageChanged: browser.storage.onChanged,
  tabs: browser.tabs,
  windows: browser.windows,
  restoreAll: () => browser.runtime.sendMessage({ type: RuntimeRequest.RestoreAll }),
  close: () => window.close(),
  t,
}).catch(logError(LogContext.RenderPopup));
