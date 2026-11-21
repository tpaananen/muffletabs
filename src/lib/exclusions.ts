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

/** The form a website exception was entered in, which is also the form it is shown in. */
export const DomainForm = {
  /** Typed in plain ASCII, such as "xn--bcher-kva.example": shown exactly as stored. */
  Ascii: "ascii",
  /** Typed with non-ASCII letters, or taken from a tab's address: shown with its "xn--" labels decoded. */
  Unicode: "unicode",
} as const;

export type DomainForm = (typeof DomainForm)[keyof typeof DomainForm];

/** A stored website exception: the ASCII pattern used for matching, and the form the user entered it in. */
export interface Exclusion {
  pattern: string;
  form: DomainForm;
}

/** `args` are the substitutions for the `messageId` text. */
export type ExclusionResult =
  | { kind: typeof ExclusionKind.Pattern; pattern: string; form: DomainForm }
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

/** Only ASCII characters. */
const ASCII = /^\p{ASCII}*$/u;

/** Validates user input and returns the pattern to store, with the form it was typed in. Accepts pasted URLs. */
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
  if (!fitsDns(host)) return invalid(MessageId.ExclusionTooLong);
  // "*.com" would lift auto-mute on most of the web.
  if (wildcard && !host.includes(".")) return invalid(MessageId.ExclusionWildcardTooBroad, [`${WILDCARD}${host}`]);

  // Only local hosts keep a port. The URL parser drops a scheme's default port, so "localhost:80" covers every port.
  const hostPort = isLocalHost(host) && url?.port ? `${host}:${url.port}` : host;
  const form = ASCII.test(trimmed) ? DomainForm.Ascii : DomainForm.Unicode;
  return { kind: ExclusionKind.Pattern, pattern: wildcard ? `${WILDCARD}${hostPort}` : hostPort, form };
}

const DOMAIN_FORMS: readonly unknown[] = Object.values(DomainForm);

/** True for an exception as the options page stores it, with its pattern exactly as parseExclusion() makes it; used on values read from storage. */
export function isExclusion(value: unknown): value is Exclusion {
  if (typeof value !== "object" || value === null) return false;
  const { pattern, form } = value as Record<string, unknown>;
  if (typeof pattern !== "string" || !DOMAIN_FORMS.includes(form)) return false;
  const result = parseExclusion(pattern);
  return result.kind === ExclusionKind.Pattern && result.pattern === pattern;
}

/** An exception as the table shows it: as typed for the ASCII form, with its "xn--" labels decoded for the Unicode one. */
export function displayPattern(exclusion: Exclusion): string {
  return exclusion.form === DomainForm.Ascii ? exclusion.pattern : toUnicodeHost(exclusion.pattern);
}

/** A port at the end of a pattern; "[::1]" ends in "]", so its colons never match. */
const PATTERN_PORT = /:(\d+)$/;

/** A pattern's host part, and its port if it has one. */
function splitPort(pattern: string): { hostPattern: string; port: string | undefined } {
  const port = PATTERN_PORT.exec(pattern)?.[1];
  return { hostPattern: port === undefined ? pattern : pattern.slice(0, -(port.length + 1)), port };
}

/** True when a host is the base domain or one of its subdomains. */
function isSameOrSubdomain(host: string, base: string): boolean {
  return host === base || host.endsWith(`.${base}`);
}

function matches(host: string, port: string, pattern: string): boolean {
  const { hostPattern, port: patternPort } = splitPort(pattern);
  if (patternPort !== undefined && patternPort !== port) return false;
  if (hostPattern.startsWith(WILDCARD)) return isSameOrSubdomain(host, hostPattern.slice(WILDCARD.length));
  return host === hostPattern;
}

/** True for an IPv4 address or a bracketed IPv6 address, as the URL parser writes them. */
export function isIpHost(host: string): boolean {
  return host.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(host);
}

/**
 * True when every address `pattern` matches is also matched by the wildcard `wildcard`, such as "a.example.com",
 * "*.a.example.com" and "example.com:3000" for "*.example.com". A wildcard with a port covers only patterns with
 * that same port. False when `wildcard` is not a wildcard.
 */
export function coversPattern(wildcard: string, pattern: string): boolean {
  const outer = splitPort(wildcard);
  if (!outer.hostPattern.startsWith(WILDCARD)) return false;
  const inner = splitPort(pattern);
  if (outer.port !== undefined && outer.port !== inner.port) return false;
  const host = inner.hostPattern.startsWith(WILDCARD) ? inner.hostPattern.slice(WILDCARD.length) : inner.hostPattern;
  return isSameOrSubdomain(host, outer.hostPattern.slice(WILDCARD.length));
}

/** True when an http(s) address belongs to one of the exceptions. */
export function isExcluded(url: string | undefined, exclusions: readonly Exclusion[]): boolean {
  if (!url || exclusions.length === 0) return false;
  const parsed = URL.parse(url);
  if (!isWebUrl(parsed)) return false;
  const host = normaliseHost(parsed.hostname);
  const port = effectivePort(parsed);
  return exclusions.some(({ pattern }) => matches(host, port, pattern));
}

/** Order of the exceptions table; the values are those of aria-sort. */
export const SortDirection = {
  Ascending: "ascending",
  Descending: "descending",
} as const;

export type SortDirection = (typeof SortDirection)[keyof typeof SortDirection];

const collator = new Intl.Collator(undefined, { numeric: true });

/**
 * Sorts exceptions by their domain as shown (see displayPattern), so "*.example.com" sits right after
 * "example.com", "xn--4caaa.com" entered in Unicode sorts as "öäö.com", and ports go in numeric order.
 * Returns a new array.
 */
export function sortExclusions(exclusions: readonly Exclusion[], direction: SortDirection): Exclusion[] {
  const domain = (exclusion: Exclusion) => {
    const shown = displayPattern(exclusion);
    return shown.startsWith(WILDCARD) ? shown.slice(WILDCARD.length) : shown;
  };
  const wildcard = (exclusion: Exclusion) => Number(exclusion.pattern.startsWith(WILDCARD));
  const sorted = [...exclusions].sort((a, b) => collator.compare(domain(a), domain(b)) || wildcard(a) - wildcard(b));
  return direction === SortDirection.Descending ? sorted.reverse() : sorted;
}
