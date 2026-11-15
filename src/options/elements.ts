/**
 * Ids and classes in options.html that options.ts looks up. The auto-mute
 * checkboxes have their setting's key as id, see BOOLEAN_SETTING_KEYS.
 * test/static-ids.test.ts checks that each of these exists in the page.
 */

export const ElementId = {
  SettingsError: "settingsError",
  PrivateHint: "privateHint",
  ExclusionsPrivateHint: "exclusionsPrivateHint",
  ExclusionForm: "exclusionForm",
  ExclusionInput: "exclusionInput",
  ExclusionError: "exclusionError",
  ExclusionList: "exclusions",
  ExclusionRow: "exclusionRow",
  PermissionHint: "permissionHint",
  GrantPermission: "grantPermission",
  ShortcutList: "shortcuts",
  ShortcutRow: "shortcutRow",
} as const;

/** Classes of the elements inside the exclusionRow and shortcutRow templates. */
export const RowClass = {
  Pattern: "pattern",
  Remove: "remove",
  Description: "description",
  Shortcut: "shortcut",
  Error: "error",
  Reset: "reset",
  Clear: "clear",
} as const;

/** Added by script, styled in options.css. */
export const RECORDING_CLASS = "recording";
