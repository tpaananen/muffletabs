/**
 * Auto-mute exclusions are host patterns. "example.com" matches that host and
 * "*.example.com" matches it plus every subdomain. A leading "www." is ignored
 * on both sides, so "example.com" also matches "www.example.com". Patterns for
 * local hosts (see isLocalHost) may carry a port: "localhost" matches every
 * port, "localhost:3000" only that one. Other hosts match on every port.
 */

import { MessageId } from "./messages.ts";
import { toUnicodeHost } from "./punycode.ts";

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

/** localhost, its subdomains and the loopback addresses. The URL parser has already normalised IPv4 forms. */
function isLocalHost(host: string): boolean {
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(host);
}

/** DNS limits on a host name, which the URL parser does not check. */
const MAX_HOST_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;

/** True when a host name, in its ASCII (punycode) form, is within the DNS length limits. */
function fitsDns(host: string): boolean {
  return host.length <= MAX_HOST_LENGTH && host.split(".").every((label) => label.length <= MAX_LABEL_LENGTH);
}

/** The port an http(s) address connects to, also when it is the scheme's default. */
function effectivePort(url: URL): string {
  return url.port || (url.protocol === "https:" ? "443" : "80");
}

/** True for an http(s) address on this machine, on any port. */
export function isLocalUrl(url: string | undefined): boolean {
  const parsed = url ? URL.parse(url) : null;
  return isWebUrl(parsed) && isLocalHost(normaliseHost(parsed.hostname));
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
  if (!fitsDns(host)) return invalid(MessageId.ExclusionTooLong);
  if (wildcard && !host.includes(".")) return invalid(MessageId.ExclusionWildcardTooBroad, [`${WILDCARD}${host}`]);

  // Only local hosts keep a port. The URL parser drops a scheme's default port, so "localhost:80" covers every port.
  const hostPort = isLocalHost(host) && url?.port ? `${host}:${url.port}` : host;
  return { kind: ExclusionKind.Pattern, pattern: wildcard ? `${WILDCARD}${hostPort}` : hostPort };
}

/** True for a pattern exactly as parseExclusion() stores it; used on values read from storage. */
export function isCanonicalPattern(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const result = parseExclusion(value);
  return result.kind === ExclusionKind.Pattern && result.pattern === value;
}

/** A port at the end of a pattern; "[::1]" ends in "]", so its colons never match. */
const PATTERN_PORT = /:(\d+)$/;

function matches(host: string, port: string, pattern: string): boolean {
  const patternPort = PATTERN_PORT.exec(pattern)?.[1];
  if (patternPort !== undefined && patternPort !== port) return false;
  const hostPattern = patternPort === undefined ? pattern : pattern.slice(0, -(patternPort.length + 1));
  if (hostPattern.startsWith(WILDCARD)) {
    const base = hostPattern.slice(WILDCARD.length);
    return host === base || host.endsWith(`.${base}`);
  }
  return host === hostPattern;
}

/** True when an http(s) address belongs to one of the patterns. */
export function isExcluded(url: string | undefined, patterns: readonly string[]): boolean {
  if (!url || patterns.length === 0) return false;
  const parsed = URL.parse(url);
  if (!isWebUrl(parsed)) return false;
  const host = normaliseHost(parsed.hostname);
  const port = effectivePort(parsed);
  return patterns.some((pattern) => matches(host, port, pattern));
}

/** Order of the exceptions table; the values are those of aria-sort. */
export const SortDirection = {
  Ascending: "ascending",
  Descending: "descending",
} as const;

export type SortDirection = (typeof SortDirection)[keyof typeof SortDirection];

const collator = new Intl.Collator(undefined, { numeric: true });

/**
 * Sorts patterns by their domain as shown, so "*.example.com" sits right after "example.com",
 * "xn--4caaa.com" sorts as "öäö.com", and ports go in numeric order. Returns a new array.
 */
export function sortExclusions(patterns: readonly string[], direction: SortDirection): string[] {
  const domain = (pattern: string) => toUnicodeHost(pattern.startsWith(WILDCARD) ? pattern.slice(WILDCARD.length) : pattern);
  const sorted = [...patterns].sort(
    (a, b) => collator.compare(domain(a), domain(b)) || Number(a.startsWith(WILDCARD)) - Number(b.startsWith(WILDCARD)),
  );
  return direction === SortDirection.Descending ? sorted.reverse() : sorted;
}
