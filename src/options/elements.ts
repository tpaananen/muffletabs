/**
 * Ids and classes in options.html that options.ts looks up. The auto-mute
 * checkboxes have their setting's key as id, see BOOLEAN_SETTING_KEYS.
 * test/static-ids.test.ts checks that each of these exists in the page.
 */

export const ElementId = {
  SettingsError: "settingsError",
  AutoMuteOffNote: "autoMuteOffNote",
  PrivateHint: "privateHint",
  ExclusionsPrivateHint: "exclusionsPrivateHint",
  ExclusionForm: "exclusionForm",
  ExclusionInput: "exclusionInput",
  ExclusionError: "exclusionError",
  ExclusionList: "exclusions",
  ExclusionsEmpty: "exclusionsEmpty",
  ExclusionRow: "exclusionRow",
  ExclusionSort: "exclusionSort",
  ExclusionSortHeader: "exclusionSortHeader",
  ExclusionsRemoveAll: "exclusionsRemoveAll",
  ExclusionsRemoveAllConfirm: "exclusionsRemoveAllConfirm",
  ExclusionsRemoveAllYes: "exclusionsRemoveAllYes",
  ExclusionsRemoveAllNo: "exclusionsRemoveAllNo",
  TabAccess: "tabAccess",
  GrantPermission: "grantPermission",
  ExclusionsAccessNote: "exclusionsAccessNote",
  LocalhostError: "localhostError",
  ShortcutsEnabled: "shortcutsEnabled",
  ShortcutsEnabledError: "shortcutsEnabledError",
  ShortcutList: "shortcuts",
  ShortcutRow: "shortcutRow",
} as const;

/** Classes of the elements inside the exclusionRow and shortcutRow templates. */
export const RowClass = {
  Pattern: "pattern",
  AsciiNote: "ascii-note",
  IdnNote: "idn-note",
  Remove: "remove",
  Description: "description",
  Shortcut: "shortcut",
  Error: "error",
  Reset: "reset",
  Clear: "clear",
} as const;

/** Links from the access notes to the tab access section. */
export const ACCESS_LINK_CLASS = "access-link";

/** Added by script, styled in options.css. */
export const RECORDING_CLASS = "recording";

/** Text for screen readers only, styled in options.css. */
export const VISUALLY_HIDDEN_CLASS = "visually-hidden";
