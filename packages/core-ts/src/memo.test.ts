import { describe, it, expect } from "vitest";
import { validateMemoText, MAX_MEMO_TEXT_BYTES } from "./memo";

describe("MEMO_TEXT UTF-8 byte length validation", () => {
  it("accepts ASCII text within the 28-byte limit", () => {
    expect(validateMemoText("hello world")).toBe("hello world");
  });

  it("accepts exactly 28 ASCII bytes", () => {
    const memo = "a".repeat(MAX_MEMO_TEXT_BYTES);
    expect(validateMemoText(memo)).toBe(memo);
  });

  it("rejects ASCII text exceeding 28 bytes", () => {
    expect(() => validateMemoText("a".repeat(MAX_MEMO_TEXT_BYTES + 1))).toThrow(RangeError);
  });

  it("accepts a multi-byte emoji string of exactly 28 bytes", () => {
    const memo = "\u{1F600}".repeat(7); // 4 bytes each
    expect(new TextEncoder().encode(memo).length).toBe(28);
    expect(validateMemoText(memo)).toBe(memo);
  });

  it("rejects a multi-byte emoji string exceeding 28 bytes, reporting bytes and characters", () => {
    const memo = "\u{1F600}".repeat(8); // 32 bytes, 16 UTF-16 units
    expect(() => validateMemoText(memo)).toThrow(/32 bytes/);
  });

  it("rejects a 28-character string that exceeds 28 bytes", () => {
    const memo = "\u00e9".repeat(28); // 56 bytes
    expect(memo.length).toBe(28);
    expect(() => validateMemoText(memo)).toThrow(/56 bytes \(28 characters\)/);
  });
});
