// Stand-in for the browser API on the options page and the toolbar button's popup, for screenshots only; see
// scripts/update-screenshots.mjs. data.js, loaded first, sets SCREENSHOT_DATA to the messages and the manifest.
// On the options page, the URL hash picks the look, tab access and theme: <classic|nova>-<access|noaccess>-<light|dark>.
(() => {
  const { messages, manifest } = globalThis.SCREENSHOT_DATA;
  const [look, access, theme] = location.hash.slice(1).split("-");
  const event = () => ({ addListener() {}, removeListener() {} });
  const area = (data) => ({
    async get(keys) {
      const names = keys == null ? Object.keys(data) : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      return Object.fromEntries(names.filter((name) => name in data).map((name) => [name, structuredClone(data[name])]));
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
    async remove() {},
  });
  const getMessage = (name, substitutions) => {
    const list = substitutions === undefined ? [] : [substitutions].flat();
    return (messages[name]?.message ?? "").replace(/\$(\d)/g, (_, i) => list[Number(i) - 1] ?? "");
  };
  /** A manifest text such as "__MSG_commandToggleAllTabs__", translated. */
  const manifestText = (text) => text.replace(/__MSG_(\w+)__/, (_, name) => getMessage(name));
  const muted = { muted: true };
  /** The tabs "mute all" tracks, listed by the popup; the radio was unmuted from the list, so it stays in it. */
  const mutedTabs = [
    { id: 11, windowId: 1, index: 0, title: "Live: City marathon coverage", url: "https://news.example/live", mutedInfo: muted },
    {
      id: 12,
      windowId: 1,
      index: 2,
      title: "Lo-fi radio for studying",
      url: "https://radio.example.com/lofi",
      mutedInfo: { muted: false },
    },
    { id: 13, windowId: 1, index: 3, title: "Product launch keynote", url: "https://video.example.org/watch?v=keynote", mutedInfo: muted },
    { id: 14, windowId: 2, index: 0, title: "Weather radar", url: "https://weather.example.net/radar", mutedInfo: muted },
  ];

  globalThis.browser = {
    i18n: { getMessage },
    storage: {
      // The example data every screenshot shows.
      sync: area({
        autoMuteExclusions: [
          { pattern: "xn--bcher-kva.example", form: "unicode" },
          { pattern: "*.example.com", form: "ascii" },
          { pattern: "localhost:3000", form: "ascii" },
        ],
        tabMenu: true,
        optionsLook: look,
        optionsTheme: theme,
      }),
      local: area({ containerExclusions: ["firefox-container-2", "firefox-container-5"], shortcutsEnabled: true }),
      session: area({ globallyMutedTabIds: mutedTabs.map((tab) => tab.id) }),
      onChanged: event(),
    },
    permissions: {
      contains: async () => access !== "noaccess",
      request: async () => true,
      onAdded: event(),
      onRemoved: event(),
    },
    tabs: {
      get: async (id) => {
        const tab = mutedTabs.find((each) => each.id === id);
        if (!tab) throw new Error(`No tab ${id}`);
        return { ...tab };
      },
      // The popup lists the tabs above, so it never asks for the unmuted ones.
      query: async () => [],
      update: async () => ({}),
      onCreated: event(),
      onRemoved: event(),
      onUpdated: event(),
    },
    action: { openPopup: async () => {} },
    windows: { update: async () => ({}) },
    runtime: {
      sendMessage: async () => {},
      getPlatformInfo: async () => ({ os: "linux" }),
      getBrowserInfo: async () => ({ version: "153.0" }),
      getManifest: () => manifest,
    },
    commands: {
      getAll: async () =>
        Object.entries(manifest.commands).map(([name, command]) => ({
          name,
          shortcut: command.suggested_key.default,
          description: manifestText(command.description),
        })),
      update: async () => {},
      reset: async () => {},
      onChanged: event(),
    },
    extension: { isAllowedIncognitoAccess: async () => true },
  };
})();
