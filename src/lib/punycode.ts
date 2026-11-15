/**
 * Decodes internationalised domain names for display. The URL parser stores
 * "öäö.com" as its ASCII form "xn--4caaa.com"; this turns it back. Only
 * decoding is needed, so the encoder half of RFC 3492 is left out.
 */

const ACE_PREFIX = "xn--";

// Bootstring parameters for punycode, RFC 3492 section 5.
const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_N = 128;
const DELIMITER = "-";
const MAX_CODE_POINT = 0x10ffff;

/** RFC 3492 section 6.1. */
function adapt(delta: number, numPoints: number, firstTime: boolean): number {
  let d = firstTime ? Math.floor(delta / DAMP) : delta >> 1;
  d += Math.floor(d / numPoints);
  let k = 0;
  while (d > ((BASE - T_MIN) * T_MAX) >> 1) {
    d = Math.floor(d / (BASE - T_MIN));
    k += BASE;
  }
  return k + Math.floor(((BASE - T_MIN + 1) * d) / (d + SKEW));
}

/** The value of a base-36 digit: a-z are 0-25, 0-9 are 26-35. */
function digitValue(char: string): number | undefined {
  const code = char.charCodeAt(0);
  if (code >= 0x61 && code <= 0x7a) return code - 0x61; // a-z
  if (code >= 0x41 && code <= 0x5a) return code - 0x41; // A-Z
  if (code >= 0x30 && code <= 0x39) return code - 0x30 + 26; // 0-9
  return undefined;
}

/** Decodes the part of a label after "xn--"; undefined when it is not valid punycode. RFC 3492 section 6.2. */
export function decodePunycode(input: string): string | undefined {
  const split = input.lastIndexOf(DELIMITER);
  const basic = split > 0 ? input.slice(0, split) : "";
  if ([...basic].some((char) => char.charCodeAt(0) >= INITIAL_N)) return undefined;
  const output = [...basic].map((char) => char.codePointAt(0) ?? 0);

  let n = INITIAL_N;
  let i = 0;
  let bias = INITIAL_BIAS;
  let pos = split > 0 ? split + 1 : 0;
  while (pos < input.length) {
    const oldI = i;
    let w = 1;
    for (let k = BASE; ; k += BASE) {
      if (pos >= input.length) return undefined;
      const digit = digitValue(input.charAt(pos++));
      if (digit === undefined) return undefined;
      i += digit * w;
      if (i > MAX_CODE_POINT * (output.length + 1)) return undefined;
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
      if (digit < t) break;
      w *= BASE - t;
    }
    bias = adapt(i - oldI, output.length + 1, oldI === 0);
    n += Math.floor(i / (output.length + 1));
    i %= output.length + 1;
    if (n > MAX_CODE_POINT) return undefined;
    output.splice(i, 0, n);
    i++;
  }
  return String.fromCodePoint(...output);
}

/** Decodes every "xn--" label of a host or pattern; a label that does not decode is kept as it is. */
export function toUnicodeHost(host: string): string {
  return host
    .split(".")
    .map((label) => (label.toLowerCase().startsWith(ACE_PREFIX) ? (decodePunycode(label.slice(ACE_PREFIX.length)) ?? label) : label))
    .join(".");
}
