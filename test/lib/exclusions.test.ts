import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  coversPattern,
  DomainForm,
  displayPattern,
  ExclusionKind,
  isExcluded,
  isExclusion,
  isIpHost,
  isLocalUrl,
  parseExclusion,
  SortDirection,
  sortExclusions,
} from "../../src/lib/exclusions.ts";
import { ascii, unicode } from "../fakes.ts";

function pattern(input: string): string | undefined {
  const result = parseExclusion(input);
  return result.kind === ExclusionKind.Pattern ? result.pattern : undefined;
}

describe("parseExclusion", () => {
  it("accepts plain and wildcard domains", () => {
    assert.equal(pattern("example.com"), "example.com");
    assert.equal(pattern("*.example.com"), "*.example.com");
  });

  it("trims, lower-cases and drops www. and a trailing dot", () => {
    assert.equal(pattern("  WWW.Example.COM. "), "example.com");
    assert.equal(pattern("*.www.example.com"), "*.example.com");
  });

  it("keeps www. when it is the registrable name", () => {
    assert.equal(pattern("www.com"), "www.com");
  });

  it("reduces a pasted URL to its host", () => {
    assert.equal(pattern("https://music.example.com:8443/watch?v=1"), "music.example.com");
    assert.equal(pattern("example.com/some/path"), "example.com");
  });

  it("keeps the port of a local address only", () => {
    assert.equal(pattern("localhost:3000"), "localhost:3000");
    assert.equal(pattern("LOCALHOST:3000"), "localhost:3000");
    assert.equal(pattern("http://localhost:3000/path"), "localhost:3000");
    assert.equal(pattern("app.localhost:5173"), "app.localhost:5173");
    assert.equal(pattern("127.0.0.1:8080"), "127.0.0.1:8080");
    assert.equal(pattern("[::1]:8080"), "[::1]:8080");
    assert.equal(pattern("localhost"), "localhost");
    assert.equal(pattern("example.com:8443"), "example.com");
  });

  it("drops a local port that is the scheme's default", () => {
    assert.equal(pattern("localhost:80"), "localhost");
    assert.equal(pattern("https://localhost:443/"), "localhost");
    assert.equal(pattern("localhost:443"), "localhost:443");
  });

  it("converts internationalised names to punycode", () => {
    assert.equal(pattern("bücher.example"), "xn--bcher-kva.example");
  });

  it("tells whether the input was typed in ASCII or with non-ASCII letters", () => {
    const form = (input: string) => {
      const result = parseExclusion(input);
      return result.kind === ExclusionKind.Pattern ? result.form : undefined;
    };
    assert.equal(form("xn--bcher-kva.example"), DomainForm.Ascii);
    assert.equal(form("https://XN--BCHER-KVA.example/x"), DomainForm.Ascii);
    assert.equal(form("example.com"), DomainForm.Ascii);
    assert.equal(form("bücher.example"), DomainForm.Unicode);
    assert.equal(form("*.bücher.example"), DomainForm.Unicode);
  });

  it("rejects empty input, misplaced wildcards and non-web addresses", () => {
    for (const input of [
      "",
      "   ",
      "*",
      "*.",
      "ex*ample.com",
      "example.*",
      "*.*.example.com",
      "about:config",
      "file:///tmp/x",
      "a b.com",
    ]) {
      assert.equal(parseExclusion(input).kind, ExclusionKind.Invalid, input);
    }
  });

  it("rejects names beyond the DNS length limits", () => {
    const label = "a".repeat(63);
    assert.equal(pattern(`${label}.example`), `${label}.example`);
    assert.equal(parseExclusion(`a${label}.example`).kind, ExclusionKind.Invalid);

    const longest = [label, label, label, "a".repeat(61)].join("."); // 253 characters
    assert.equal(pattern(longest), longest);
    assert.equal(parseExclusion(`a${longest.slice(2)}a.b`).kind, ExclusionKind.Invalid);
    assert.equal(parseExclusion(`*.${longest}`).kind, ExclusionKind.Pattern);
    assert.equal(isExclusion({ pattern: `x${longest}`, form: DomainForm.Ascii }), false);
  });

  it("checks the length of internationalised names in their punycode form", () => {
    // 60 characters, but the punycode form is longer than 63.
    assert.equal(parseExclusion(`${"ü".repeat(60)}.example`).kind, ExclusionKind.Invalid);
  });

  it("rejects a wildcard for a whole top-level domain", () => {
    for (const input of ["*.com", "*.uk", "*.localhost", "*.COM."]) {
      assert.equal(parseExclusion(input).kind, ExclusionKind.Invalid, input);
    }
    assert.equal(pattern("com"), "com");
    assert.equal(pattern("*.co.uk"), "*.co.uk");
  });
});

describe("isExclusion", () => {
  it("accepts only patterns as parseExclusion stores them", () => {
    for (const value of ["example.com", "*.example.com", "xn--bcher-kva.example", "localhost:3000", "[::1]:8080"]) {
      assert.equal(isExclusion({ pattern: value, form: DomainForm.Ascii }), true, value);
      assert.equal(isExclusion({ pattern: value, form: DomainForm.Unicode }), true, value);
    }
    for (const value of [
      "Example.com",
      "www.example.com",
      "https://example.com/",
      "*.com",
      "*.",
      "",
      " example.com",
      "example.com:8443",
      "localhost:03000",
      "localhost:80",
      "bücher.example",
      3,
      null,
    ]) {
      assert.equal(isExclusion({ pattern: value, form: DomainForm.Ascii }), false, String(value));
    }
  });

  it("needs an object with a known form", () => {
    for (const value of ["example.com", null, 3, {}, { pattern: "example.com" }, { pattern: "example.com", form: "punycode" }]) {
      assert.equal(isExclusion(value), false, JSON.stringify(value));
    }
  });
});

describe("displayPattern", () => {
  it("shows an ASCII-typed domain as typed and decodes a Unicode-typed one", () => {
    assert.equal(displayPattern({ pattern: "*.xn--bcher-kva.de", form: DomainForm.Ascii }), "*.xn--bcher-kva.de");
    assert.equal(displayPattern({ pattern: "*.xn--bcher-kva.de", form: DomainForm.Unicode }), "*.bücher.de");
    assert.equal(displayPattern({ pattern: "example.com", form: DomainForm.Unicode }), "example.com");
  });
});

describe("isExcluded", () => {
  const patterns = ascii("example.com", "*.video.test");

  it("matches the exact host, with or without www.", () => {
    assert.equal(isExcluded("https://example.com/", patterns), true);
    assert.equal(isExcluded("http://www.example.com/a", patterns), true);
    assert.equal(isExcluded("https://EXAMPLE.com.:8080/", patterns), true);
    assert.equal(isExcluded("HTTPS://example.com/", patterns), true);
  });

  it("does not match subdomains of a plain pattern", () => {
    assert.equal(isExcluded("https://music.example.com/", patterns), false);
  });

  it("matches a wildcard's base domain and all subdomains", () => {
    assert.equal(isExcluded("https://video.test/", patterns), true);
    assert.equal(isExcluded("https://www.video.test/", patterns), true);
    assert.equal(isExcluded("https://a.b.video.test/", patterns), true);
  });

  it("does not match look-alike suffixes", () => {
    assert.equal(isExcluded("https://notexample.com/", patterns), false);
    assert.equal(isExcluded("https://notvideo.test/", patterns), false);
    assert.equal(isExcluded("https://example.com.evil.test/", patterns), false);
  });

  it("ignores non-web and missing addresses", () => {
    assert.equal(isExcluded("about:blank", patterns), false);
    assert.equal(isExcluded("file:///example.com", patterns), false);
    assert.equal(isExcluded(undefined, patterns), false);
    assert.equal(isExcluded("https://example.com/", []), false);
  });

  it("matches local patterns on every port, or only on the port they name", () => {
    const local = ascii("localhost", "127.0.0.1:3000", "[::1]:8080");
    assert.equal(isExcluded("http://localhost/", local), true);
    assert.equal(isExcluded("http://localhost:5173/", local), true);
    assert.equal(isExcluded("http://127.0.0.1:3000/", local), true);
    assert.equal(isExcluded("http://127.0.0.1:4000/", local), false);
    assert.equal(isExcluded("http://127.0.0.1/", local), false);
    assert.equal(isExcluded("http://[::1]:8080/", local), true);
    assert.equal(isExcluded("http://[::1]/", local), false);
  });

  it("compares a pattern's port with the scheme's default port", () => {
    assert.equal(isExcluded("https://localhost/", ascii("localhost:443")), true);
    assert.equal(isExcluded("http://localhost/", ascii("localhost:443")), false);
  });

  it("does not let a port pattern for one local host match another", () => {
    assert.equal(isExcluded("http://localhost:3000/", ascii("127.0.0.1:3000")), false);
  });
});

describe("isLocalUrl", () => {
  it("accepts localhost, its subdomains and loopback addresses on any port", () => {
    for (const url of [
      "http://localhost/",
      "https://LOCALHOST.:8443/x",
      "http://app.localhost:5173/",
      "http://127.0.0.1:3000/",
      "http://127.1.2.3/",
      "http://127.1/",
      "http://[::1]:8080/",
    ]) {
      assert.equal(isLocalUrl(url), true, url);
    }
  });

  it("rejects other hosts and non-web addresses", () => {
    for (const url of [
      "https://example.com/",
      "http://128.0.0.1/",
      "http://notlocalhost/",
      "http://localhost.example.com/",
      "about:blank",
      "file:///tmp/x",
      "",
    ]) {
      assert.equal(isLocalUrl(url), false, url);
    }
    assert.equal(isLocalUrl(undefined), false);
  });
});

describe("isIpHost", () => {
  it("is true for IPv4 and IPv6 addresses only", () => {
    for (const host of ["127.0.0.1", "192.168.1.1", "[::1]", "[2001:db8::1]"]) assert.equal(isIpHost(host), true, host);
    for (const host of ["example.com", "localhost", "1.example.com", "1.2.3.com"]) assert.equal(isIpHost(host), false, host);
  });
});

describe("coversPattern", () => {
  it("covers the base domain, its subdomains and the wildcards under it", () => {
    for (const pattern of ["example.com", "news.example.com", "*.example.com", "*.a.news.example.com", "example.com:3000"]) {
      assert.equal(coversPattern("*.example.com", pattern), true, pattern);
    }
  });

  it("does not cover look-alike suffixes, parent domains or other websites", () => {
    for (const pattern of ["notexample.com", "com", "*.com", "other.com"]) {
      assert.equal(coversPattern("*.news.example.com", pattern) || coversPattern("*.example.com", pattern), false, pattern);
    }
    assert.equal(coversPattern("*.news.example.com", "example.com"), false);
  });

  it("with a port, covers only patterns with that port", () => {
    assert.equal(coversPattern("*.app.localhost:3000", "x.app.localhost:3000"), true);
    assert.equal(coversPattern("*.app.localhost:3000", "x.app.localhost:4000"), false);
    assert.equal(coversPattern("*.app.localhost:3000", "app.localhost"), false);
    assert.equal(coversPattern("*.app.localhost", "x.app.localhost:4000"), true);
  });

  it("is false for a pattern that is not a wildcard", () => {
    assert.equal(coversPattern("example.com", "example.com"), false);
  });
});

describe("sortExclusions", () => {
  /** The patterns of sortExclusions' result. */
  const sorted = (...args: Parameters<typeof sortExclusions>) => sortExclusions(...args).map((e) => e.pattern);

  it("puts a wildcard right after its domain", () => {
    assert.deepEqual(sorted(ascii("*.example.com", "music.example.org", "example.com", "b.com"), SortDirection.Ascending), [
      "b.com",
      "example.com",
      "*.example.com",
      "music.example.org",
    ]);
  });

  it("orders ports numerically", () => {
    assert.deepEqual(sorted(ascii("localhost:10000", "localhost:8080", "localhost"), SortDirection.Ascending), [
      "localhost",
      "localhost:8080",
      "localhost:10000",
    ]);
  });

  it("sorts internationalised domains by how they are shown", () => {
    // xn--bcher-kva.de is bücher.de.
    assert.deepEqual(sorted(unicode("zoo.com", "xn--bcher-kva.de", "car.com"), SortDirection.Ascending), [
      "xn--bcher-kva.de",
      "car.com",
      "zoo.com",
    ]);
    // Typed in its ASCII form, it is shown and sorted as typed.
    assert.deepEqual(sorted(ascii("zoo.com", "xn--bcher-kva.de", "car.com"), SortDirection.Ascending), [
      "car.com",
      "xn--bcher-kva.de",
      "zoo.com",
    ]);
  });

  it("reverses for descending and leaves the input as it was", () => {
    const input = ascii("b.com", "a.com", "*.a.com");
    assert.deepEqual(sorted(input, SortDirection.Descending), ["b.com", "*.a.com", "a.com"]);
    assert.deepEqual(input, ascii("b.com", "a.com", "*.a.com"));
  });
});
