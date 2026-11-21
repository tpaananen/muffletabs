import type { MessageId } from "../lib/messages.ts";

/** Translates a text the code names. */
export type Translate = (name: MessageId, substitutions?: string | string[]) => string;

/** browser.i18n.getMessage, or a fake of it. */
export type GetMessage = (name: string, substitutions?: string | string[]) => string;

/** Private-use character that marks where a data-i18n-code value goes. */
const CODE_MARK = "\uE000";

export interface I18n {
  /** Translates a text the code names; the name `t` follows the common i18n convention. */
  t: Translate;
  /** Fills in texts named by data-i18n* attributes, including inside templates. */
  localize(root: ParentNode): void;
}

export function createI18n(getMessage: GetMessage): I18n {
  /** Looks up any text, e.g. one named in the page's data-i18n* attributes. */
  const getText = (name: string, substitutions?: string | string[]) => getMessage(name, substitutions) || name;

  const localize = (root: ParentNode): void => {
    for (const element of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
      const name = element.dataset.i18n ?? "";
      const codes = element.dataset.i18nCode?.split("|");
      if (!codes) {
        element.textContent = getText(name);
        continue;
      }
      // Substitutions are shown as <code>: odd parts of the split are their indexes.
      const parts = getText(
        name,
        codes.map((_, i) => `${CODE_MARK}${i}${CODE_MARK}`),
      ).split(CODE_MARK);
      element.replaceChildren(
        ...parts.map((part, i) => {
          if (i % 2 === 0) return part;
          const code = document.createElement("code");
          code.textContent = codes[Number(part)] ?? "";
          return code;
        }),
      );
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]")) {
      element.setAttribute("placeholder", getText(element.dataset.i18nPlaceholder ?? ""));
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-aria-label]")) {
      element.setAttribute("aria-label", getText(element.dataset.i18nAriaLabel ?? ""));
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
      element.title = getText(element.dataset.i18nTitle ?? "");
    }
    for (const template of root.querySelectorAll("template")) {
      localize(template.content);
    }
  };

  return { t: getText, localize };
}
