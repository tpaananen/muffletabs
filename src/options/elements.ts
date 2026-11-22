/**
 * Ids and classes in options.html that the options page scripts look up. The auto-mute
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
  ExclusionClear: "exclusionClear",
  ExclusionAdd: "exclusionAdd",
  ExclusionError: "exclusionError",
  ExclusionList: "exclusions",
  ExclusionsEmpty: "exclusionsEmpty",
  ExclusionsContainerIdNote: "exclusionsContainerIdNote",
  ExclusionRow: "exclusionRow",
  ContainerRow: "containerRow",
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
  LookAuto: "lookAuto",
  LookClassic: "lookClassic",
  LookNova: "lookNova",
  LookError: "lookError",
  ThemeAuto: "themeAuto",
  ThemeLight: "themeLight",
  ThemeDark: "themeDark",
  SyncSettings: "syncSettings",
  SyncError: "syncError",
  ToolbarExplainer: "toolbarExplainer",
  ToolbarIcon: "toolbarIcon",
} as const;

/** Classes of the elements inside the exclusionRow, containerRow and shortcutRow templates. */
export const RowClass = {
  Pattern: "pattern",
  PatternToggle: "pattern-toggle",
  AsciiNote: "ascii-note",
  IdnNote: "idn-note",
  ContainerNote: "container-note",
  Remove: "remove",
  Title: "command-title",
  Description: "command-description",
  DescriptionRow: "command-description-row",
  PressNewKey: "press-new-key",
  Shortcut: "shortcut",
  Error: "error",
  Edit: "edit",
  Reset: "reset",
  Clear: "clear",
} as const;

/** Added by script, styled in options.css. */
export const RECORDING_CLASS = "recording";

/** Text for screen readers only, styled in options.css. */
export const VISUALLY_HIDDEN_CLASS = "visually-hidden";
