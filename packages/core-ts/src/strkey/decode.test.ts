import { describe, expect, it } from "vitest";
import { StrKey } from "@stellar/stellar-sdk";
import { decodeAccountId, sanitizeAddress } from "./index";

const valid = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const NON_PRINTABLE = "address contains non-printable characters in its body";

describe("sanitizeAddress", () => {
  it("strips leading and trailing ASCII whitespace", () => {
    expect(sanitizeAddress(`  ${valid}\t\n`)).toBe(valid);
  });

  it("strips leading and trailing zero-width spaces", () => {
    expect(sanitizeAddress(`\u200B${valid}\u200B`)).toBe(valid);
  });

  it("strips a mix of whitespace and zero-width spaces", () => {
    expect(sanitizeAddress(` \u200B ${valid} \u200B `)).toBe(valid);
  });

  it("leaves an already-clean address untouched", () => {
    expect(sanitizeAddress(valid)).toBe(valid);
  });

  it("rejects non-printable characters embedded in the body", () => {
    const embedded = `${valid.slice(0, 10)}\u200B${valid.slice(10)}`;
    expect(() => sanitizeAddress(embedded)).toThrow(NON_PRINTABLE);
  });

  it("rejects embedded control characters", () => {
    const embedded = `${valid.slice(0, 10)}\u0000${valid.slice(10)}`;
    expect(() => sanitizeAddress(embedded)).toThrow(NON_PRINTABLE);
  });

  it("rejects non-string input", () => {
    expect(() => sanitizeAddress(42 as never)).toThrow("address must be a string");
  });
});

describe("decodeAccountId", () => {
  const reference = new Uint8Array(StrKey.decodeEd25519PublicKey(valid));

  it("decodes a clean address to the same bytes as the Stellar SDK", () => {
    expect(decodeAccountId(valid)).toEqual(reference);
  });

  it("decodes an address with surrounding whitespace and zero-width spaces", () => {
    expect(decodeAccountId(` \u200B${valid}\u200B `)).toEqual(reference);
  });

  it("throws when non-printable characters are embedded", () => {
    const embedded = `${valid.slice(0, 10)}\u200B${valid.slice(10)}`;
    expect(() => decodeAccountId(embedded)).toThrow(NON_PRINTABLE);
  });

  it("throws on a corrupted checksum", () => {
    const bad = valid.slice(0, -1) + (valid.endsWith("Z") ? "A" : "Z");
    expect(() => decodeAccountId(bad)).toThrow();
  });
});
