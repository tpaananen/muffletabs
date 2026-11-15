/**
 * Auto-mute exclusions are host patterns. "example.com" matches that host and
 * "*.example.com" matches it plus every subdomain. A leading "www." is ignored
 * on both sides, so "example.com" also matches "www.example.com".
 */

import { MessageId } from "./messages.ts";

/** What parseExclusion() made of the input. */
export const ExclusionKind = {
  Pattern: "pattern",
  Invalid: "invalid",
} as const;

export type ExclusionKind = (typeof ExclusionKind)[keyof typeof ExclusionKind];

/** `args` are the substitutions for the `messageId` text. */
export type ExclusionResult =
  | { kind: typeof ExclusionKind.Pattern; pattern: string }
  | { kind: typeof ExclusionKind.Invalid; messageId: MessageId; args?: string[] };

const WILDCARD = "*.";

function invalid(messageId: MessageId, args?: string[]): ExclusionResult {
  return args ? { kind: ExclusionKind.Invalid, messageId, args } : { kind: ExclusionKind.Invalid, messageId };
}

/** Drops a leading "www." unless that would leave a bare top-level domain. */
function stripWww(host: string): string {
  const rest = host.startsWith("www.") ? host.slice(4) : host;
  return rest.includes(".") ? rest : host;
}

/** True for http(s) addresses. The URL parser always lower-cases the scheme. */
function isWebUrl(url: URL | null): url is URL {
  return url?.protocol === "http:" || url?.protocol === "https:";
}

function normaliseHost(hostname: string): string {
  return stripWww(hostname.replace(/\.$/, ""));
}

/** Validates user input and returns the pattern to store. Accepts pasted URLs. */
export function parseExclusion(input: string): ExclusionResult {
  const trimmed = input.trim();
  let text = trimmed.toLowerCase();
  if (!text) return invalid(MessageId.ExclusionEmpty);

  const wildcard = text.startsWith(WILDCARD);
  if (wildcard) text = text.slice(WILDCARD.length);
  if (text.includes("*")) return invalid(MessageId.ExclusionMisplacedWildcard);

  const url = URL.parse(text.includes("://") ? text : `http://${text}`);
  const host = isWebUrl(url) ? normaliseHost(url.hostname) : "";
  if (!host) return invalid(MessageId.ExclusionInvalidDomain, [trimmed]);
  // "*.com" would lift auto-mute on most of the web.
  if (wildcard && !host.includes(".")) return invalid(MessageId.ExclusionWildcardTooBroad, [`${WILDCARD}${host}`]);

  return { kind: ExclusionKind.Pattern, pattern: wildcard ? `${WILDCARD}${host}` : host };
}

/** True for a pattern exactly as parseExclusion() stores it; used on values read from storage. */
export function isCanonicalPattern(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const result = parseExclusion(value);
  return result.kind === ExclusionKind.Pattern && result.pattern === value;
}

function matches(host: string, pattern: string): boolean {
  if (pattern.startsWith(WILDCARD)) {
    const base = pattern.slice(WILDCARD.length);
    return host === base || host.endsWith(`.${base}`);
  }
  return host === pattern;
}

/** True when an http(s) address belongs to one of the patterns. */
export function isExcluded(url: string | undefined, patterns: readonly string[]): boolean {
  if (!url || patterns.length === 0) return false;
  const parsed = URL.parse(url);
  if (!isWebUrl(parsed)) return false;
  const host = normaliseHost(parsed.hostname);
  return patterns.some((pattern) => matches(host, pattern));
}
