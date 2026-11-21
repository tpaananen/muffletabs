import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { domainToASCII, domainToUnicode } from "node:url";
import { decodePunycode, toUnicodeHost } from "../../src/lib/punycode.ts";

describe("decodePunycode", () => {
  it("decodes the RFC 3492 sample strings", () => {
    assert.equal(decodePunycode("egbpdaj6bu4bxfgehfvwxn"), "ليهمابتكلموشعربي؟");
    assert.equal(decodePunycode("ihqwcrb4cv8a8dqg056pqjye"), "他们为什么不说中文");
    assert.equal(decodePunycode("3B-ww4c5e180e575a65lsy2b"), "3年B組金八先生");
  });

  it("rejects input that is not punycode", () => {
    assert.equal(decodePunycode("ä-abc"), undefined);
    assert.equal(decodePunycode("abc!"), undefined);
    assert.equal(decodePunycode("99999999999"), undefined);
  });

  it("reads upper-case digits like lower-case ones", () => {
    assert.equal(decodePunycode("bcher-KVA"), "bücher");
  });

  it("rejects input that ends inside a number", () => {
    assert.equal(decodePunycode("z"), undefined);
  });

  it("decodes up to the last code point, and rejects one past it", () => {
    assert.equal(decodePunycode("dn32g"), String.fromCodePoint(0x10ffff));
    assert.equal(decodePunycode("en32g"), undefined);
  });
});

describe("toUnicodeHost", () => {
  it("decodes every xn-- label and leaves the others", () => {
    assert.equal(toUnicodeHost("xn--4caaa3ebbb.com"), "öäöäöäö.com");
    assert.equal(toUnicodeHost("*.sub.xn--bcher-kva.example"), "*.sub.bücher.example");
    assert.equal(toUnicodeHost("example.com"), "example.com");
    assert.equal(toUnicodeHost("localhost:3000"), "localhost:3000");
  });

  it("keeps a label that does not decode", () => {
    assert.equal(toUnicodeHost("xn--ä.com"), "xn--ä.com");
  });

  it("agrees with Node's URL module", () => {
    for (const domain of ["öäöäöäö.com", "bücher.de", "日本語.jp", "пример.рф", "mañana.com", "😀.example"]) {
      const ascii = domainToASCII(domain);
      assert.equal(toUnicodeHost(ascii), domainToUnicode(ascii), ascii);
    }
  });
});
