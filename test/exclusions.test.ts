import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ExclusionKind, isCanonicalPattern, isExcluded, parseExclusion } from "../src/lib/exclusions.ts";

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

  it("converts internationalised names to punycode", () => {
    assert.equal(pattern("bücher.example"), "xn--bcher-kva.example");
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

  it("rejects a wildcard for a whole top-level domain", () => {
    for (const input of ["*.com", "*.uk", "*.localhost", "*.COM."]) {
      assert.equal(parseExclusion(input).kind, ExclusionKind.Invalid, input);
    }
    assert.equal(pattern("com"), "com");
    assert.equal(pattern("*.co.uk"), "*.co.uk");
  });
});

describe("isCanonicalPattern", () => {
  it("accepts only patterns as parseExclusion stores them", () => {
    for (const value of ["example.com", "*.example.com", "xn--bcher-kva.example"]) {
      assert.equal(isCanonicalPattern(value), true, value);
    }
    for (const value of ["Example.com", "www.example.com", "https://example.com/", "*.com", "*.", "", " example.com", 3, null]) {
      assert.equal(isCanonicalPattern(value), false, String(value));
    }
  });
});

describe("isExcluded", () => {
  const patterns = ["example.com", "*.video.test"];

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
});
