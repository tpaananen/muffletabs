const ELLIPSIS = "…";

/**
 * Shortens text longer than `max` characters by cutting out its middle, so
 * both ends stay readable: for a domain the end names the website, the start
 * the subdomain. The result, ellipsis included, is `max` characters long.
 */
export function shortenMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  const keep = max - ELLIPSIS.length;
  const tail = Math.ceil(keep / 2);
  return `${text.slice(0, keep - tail)}${ELLIPSIS}${text.slice(text.length - tail)}`;
}
