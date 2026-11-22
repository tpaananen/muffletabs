import type { ValueOf } from "./types.ts";

/**
 * Ids of the texts in static/_locales/<lang>/messages.json that the code looks
 * up. Texts used only by the manifest or by data-i18n* attributes in HTML are
 * not listed; test/static-ids.test.ts checks that every id here and there exists.
 */
export const MessageId = {
  ExtensionName: "extensionName",
  ActionTitleMute: "actionTitleMute",
  ActionTitleRestore: "actionTitleRestore",
  ActionTitleList: "actionTitleList",
  ActionTitleListUnmuted: "actionTitleListUnmuted",
  TabMenuMuteAll: "tabMenuMuteAll",
  TabMenuUnmuteAll: "tabMenuUnmuteAll",
  TabMenuUnmuteAllCount: "tabMenuUnmuteAllCount",
  TabMenuAllowSound: "tabMenuAllowSound",
  TabMenuMuteSite: "tabMenuMuteSite",
  TabMenuAllowSubdomains: "tabMenuAllowSubdomains",
  TabMenuMuteSubdomains: "tabMenuMuteSubdomains",
  TabMenuAllowSoundNoAccess: "tabMenuAllowSoundNoAccess",
  TabMenuAllowSubdomainsNoAccess: "tabMenuAllowSubdomainsNoAccess",
  TabMenuAllowContainer: "tabMenuAllowContainer",
  TabMenuAllowContainerAutoMuteOff: "tabMenuAllowContainerAutoMuteOff",
  TabMenuAllowContainerNoContainerTabs: "tabMenuAllowContainerNoContainerTabs",
  TabMenuMuteContainer: "tabMenuMuteContainer",

  SaveFailed: "saveFailed",
  PermissionDenied: "permissionDenied",
  LocalhostPermissionDenied: "localhostPermissionDenied",

  ExclusionEmpty: "exclusionEmpty",
  ExclusionMisplacedWildcard: "exclusionMisplacedWildcard",
  ExclusionInvalidDomain: "exclusionInvalidDomain",
  ExclusionWildcardTooBroad: "exclusionWildcardTooBroad",
  ExclusionTooLong: "exclusionTooLong",
  ExclusionRemoveLabel: "exclusionRemoveLabel",
  ExclusionIdnNote: "exclusionIdnNote",
  ExclusionShowAscii: "exclusionShowAscii",
  ExclusionShowUnicode: "exclusionShowUnicode",
  ContainerLabel: "containerLabel",
  ContainerNote: "containerNote",

  ShortcutKeyNotAllowed: "shortcutKeyNotAllowed",
  ShortcutSuperKey: "shortcutSuperKey",
  ShortcutMediaModifiers: "shortcutMediaModifiers",
  ShortcutNeedModifier: "shortcutNeedModifier",
  ShortcutNeedModifierMac: "shortcutNeedModifierMac",
  ShortcutTooManyModifiers: "shortcutTooManyModifiers",
  ShortcutConflict: "shortcutConflict",
  ShortcutRejected: "shortcutRejected",
  ShortcutNotSet: "shortcutNotSet",
  ShortcutTitleAllTabs: "shortcutTitleAllTabs",
  ShortcutDescriptionAllTabs: "shortcutDescriptionAllTabs",
  ShortcutEditLabel: "shortcutEditLabel",
  ShortcutEditHint: "shortcutEditHint",
  ShortcutInputLabel: "shortcutInputLabel",
  ShortcutResetLabel: "shortcutResetLabel",
  ShortcutClearLabel: "shortcutClearLabel",

  PopupSwitchToTab: "popupSwitchToTab",
  PopupUnmuteLabel: "popupUnmuteLabel",
  PopupMuteLabel: "popupMuteLabel",
  PopupHeading: "popupHeading",
  PopupHeadingUnmuted: "popupHeadingUnmuted",
} as const;

export type MessageId = ValueOf<typeof MessageId>;
