import { describe, expect, it } from "vitest";
import {
  decideDeposit,
  extractRouting,
  quarantineReason,
  QUARANTINE_REASONS,
  RECOMMENDED_ACTIONS,
  reconcileDeposits,
} from "../index";
import type { RoutingInput, RoutingResult } from "../index";

const G = "GAYCUYT553C5LHVE2XPW5GMEJT4BXGM7AHMJWLAPZP53KJO7EIQADRSI";
const M = "MAYCUYT553C5LHVE2XPW5GMEJT4BXGM7AHMJWLAPZP53KJO7EIQACAAAAAAAAAAAFLKXQ";

const route = (over: Partial<RoutingInput>): RoutingResult =>
  extractRouting({ destination: G, memoType: "none", memoValue: null, sourceAccount: null, ...over });

describe("quarantineReason", () => {
  it("returns null for a routable G + MEMO_ID deposit", () => {
    expect(quarantineReason(route({ memoType: "id", memoValue: "42" }))).toBeNull();
  });

  it("returns null for a muxed destination", () => {
    expect(quarantineReason(route({ destination: M }))).toBeNull();
  });

  it("quarantines a G-address with no memo", () => {
    expect(quarantineReason(route({}))).toBe("QUARANTINE_NO_ROUTING_ID");
  });

  it("quarantines unroutable text memos", () => {
    expect(quarantineReason(route({ memoType: "text", memoValue: "hello" }))).toBe("QUARANTINE_UNROUTABLE_MEMO");
  });

  it("quarantines hash memos as unroutable", () => {
    expect(quarantineReason(route({ memoType: "hash", memoValue: "ab".repeat(32) }))).toBe(
      "QUARANTINE_UNROUTABLE_MEMO"
    );
  });

  it("quarantines a contract sender", () => {
    const contract = "CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526";
    const result = route({ sourceAccount: contract });
    expect(result.warnings.some((w) => w.code === "CONTRACT_SENDER_DETECTED")).toBe(true);
    expect(quarantineReason(result)).toBe("QUARANTINE_CONTRACT_SENDER");
  });

  it("quarantines unparseable destinations", () => {
    expect(quarantineReason(route({ destination: "GNOTANADDRESSATALLXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX" }))).toBe(
      "QUARANTINE_INVALID_DESTINATION"
    );
  });

  it("is driven purely by warning codes (hand-built results)", () => {
    const base = { destinationBaseAccount: G, routingId: "1", routingSource: "memo" as const };
    const w = (code: string, severity = "error") => ({ code, severity, message: "" }) as never;
    expect(quarantineReason({ ...base, warnings: [w("INVALID_DESTINATION")] })).toBe("QUARANTINE_CONTRACT_DESTINATION");
    expect(quarantineReason({ ...base, warnings: [w("MEMO_ID_INVALID_FORMAT")] })).toBe("QUARANTINE_INVALID_MEMO_ID");
    expect(quarantineReason({ ...base, warnings: [w("MISSING_REQUIRED_MEMO")] })).toBe("QUARANTINE_NO_ROUTING_ID");
    expect(quarantineReason({ ...base, warnings: undefined as never })).toBeNull();
    expect(quarantineReason({ ...base, routingId: null, warnings: [] })).toBe("QUARANTINE_NO_ROUTING_ID");
  });

  it("has a recommended action for every reason", () => {
    for (const reason of QUARANTINE_REASONS) {
      expect(RECOMMENDED_ACTIONS[reason].length).toBeGreaterThan(10);
    }
  });
});

describe("decideDeposit", () => {
  it("credits with a decimal-string routing id, even above 2^53", () => {
    const d = decideDeposit(route({ memoType: "id", memoValue: "18446744073709551615" }));
    expect(d).toMatchObject({ action: "credit", baseAccount: G, routingId: "18446744073709551615" });
  });

  it("credits muxed addresses and reports non-blocking flags", () => {
    const d = decideDeposit(route({ destination: ` ${M} ` }));
    expect(d.action).toBe("credit");
    expect(d.flags).toContain("NON_CANONICAL_ADDRESS");
  });

  it("quarantines with a recommended action and base account", () => {
    const d = decideDeposit(route({}));
    expect(d).toMatchObject({
      action: "quarantine",
      reason: "QUARANTINE_NO_ROUTING_ID",
      baseAccount: G,
    });
    expect(d.action === "quarantine" && d.recommendedAction).toBe(RECOMMENDED_ACTIONS.QUARANTINE_NO_ROUTING_ID);
  });

  it("uses a null base account when none could be derived", () => {
    const d = decideDeposit({ destinationBaseAccount: null, routingId: null, routingSource: "none", warnings: [] });
    expect(d).toMatchObject({ action: "quarantine", baseAccount: null });
  });
});

describe("reconcileDeposits", () => {
  const inputs: RoutingInput[] = [
    { destination: G, memoType: "id", memoValue: "7", sourceAccount: null },
    { destination: G, memoType: "id", memoValue: "7", sourceAccount: null },
    { destination: M, memoType: "none", memoValue: null, sourceAccount: null },
    { destination: G, memoType: "text", memoValue: "hi", sourceAccount: null },
    { destination: G, memoType: "none", memoValue: null, sourceAccount: null },
    { destination: 5 as never, memoType: "none", memoValue: null, sourceAccount: null },
  ];

  it("keeps input order and never aborts on a bad row", () => {
    const { items } = reconcileDeposits(inputs);
    expect(items.map((i) => i.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(items[5].error).toMatch(/destination must be a non-empty string/);
    expect(items[5].result).toBeNull();
    expect(items[5].decision).toMatchObject({ action: "quarantine", reason: "QUARANTINE_INVALID_DESTINATION" });
  });

  it("summarises credits, reasons, warnings and duplicate routes", () => {
    const { summary } = reconcileDeposits(inputs);
    expect(summary).toMatchObject({ total: 6, credited: 3, quarantined: 3 });
    expect(summary.byReason).toEqual({
      QUARANTINE_UNROUTABLE_MEMO: 1,
      QUARANTINE_NO_ROUTING_ID: 1,
      QUARANTINE_INVALID_DESTINATION: 1,
    });
    expect(summary.creditsByRoute[`${G}:7`]).toBe(2);
    expect(Object.values(summary.byWarning).every((n) => n > 0)).toBe(true);
  });

  it("handles an empty batch", () => {
    expect(reconcileDeposits([]).summary).toMatchObject({ total: 0, credited: 0, quarantined: 0 });
  });

  it("reports non-Error throws as strings", () => {
    const bad = { get destination(): string { throw "boom"; }, memoType: "none", memoValue: null, sourceAccount: null } as never;
    expect(reconcileDeposits([bad]).items[0].error).toBe("boom");
  });
});
