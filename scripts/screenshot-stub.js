// Stand-in for the browser API on the options page, for screenshots only; see scripts/update-screenshots.mjs.
// data.js, loaded first, sets SCREENSHOT_DATA to the messages and the manifest.
// The URL hash picks the look, tab access and theme: <classic|nova>-<access|noaccess>-<light|dark>.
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
  /** A manifest text such as "__MSG_commandToggleActiveTab__", translated. */
  const manifestText = (text) => text.replace(/__MSG_(\w+)__/, (_, name) => getMessage(name));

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
      session: area({}),
      onChanged: event(),
    },
    permissions: {
      contains: async () => access !== "noaccess",
      request: async () => true,
      onAdded: event(),
      onRemoved: event(),
    },
    runtime: {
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
