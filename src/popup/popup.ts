/**
 * Entry point of the toolbar button's popup, and the only place it reaches for browser.*: the list is given
 * what it needs, see muted-list.ts.
 */
import { LogContext, logError } from "../lib/log.ts";
import { RuntimeRequest } from "../lib/runtime-requests.ts";
import { createI18n } from "../ui/i18n.ts";
import { initMutedList } from "./muted-list.ts";

const { t, localize } = createI18n((name, substitutions) => browser.i18n.getMessage(name, substitutions));
localize(document);

initMutedList({
  session: browser.storage.session,
  onStorageChanged: browser.storage.onChanged,
  tabs: browser.tabs,
  onTabsChanged(listener) {
    browser.tabs.onCreated.addListener(listener);
    browser.tabs.onRemoved.addListener(listener);
    browser.tabs.onUpdated.addListener(listener, { properties: ["mutedInfo", "title", "url"] });
  },
  windows: browser.windows,
  restoreAll: () => browser.runtime.sendMessage({ type: RuntimeRequest.RestoreAll }),
  muteAll: () => browser.runtime.sendMessage({ type: RuntimeRequest.MuteAll }),
  muteTab: (tabId) => browser.runtime.sendMessage({ type: RuntimeRequest.MuteTab, tabId }),
  close: () => window.close(),
  t,
}).catch(logError(LogContext.RenderPopup));
