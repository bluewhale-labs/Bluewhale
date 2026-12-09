import type { RoutingResult } from "./types";
import { routingIdToJSON } from "./result";

/**
 * Why a deposit cannot be credited automatically. The first five reasons are
 * the normative list in `spec/deposit-quarantine.md`;
 * `QUARANTINE_INVALID_DESTINATION` is an SDK extension for destinations that
 * are not parseable at all (bad checksum, wrong length, unknown prefix).
 */
export type QuarantineReason =
  | "QUARANTINE_CONTRACT_DESTINATION"
  | "QUARANTINE_INVALID_DESTINATION"
  | "QUARANTINE_CONTRACT_SENDER"
  | "QUARANTINE_INVALID_MEMO_ID"
  | "QUARANTINE_UNROUTABLE_MEMO"
  | "QUARANTINE_NO_ROUTING_ID";

/** Every reason, in the precedence order used by {@link quarantineReason}. */
export const QUARANTINE_REASONS: readonly QuarantineReason[] = Object.freeze([
  "QUARANTINE_CONTRACT_DESTINATION",
  "QUARANTINE_INVALID_DESTINATION",
  "QUARANTINE_CONTRACT_SENDER",
  "QUARANTINE_INVALID_MEMO_ID",
  "QUARANTINE_UNROUTABLE_MEMO",
  "QUARANTINE_NO_ROUTING_ID",
]);

/** What an operator should do next for each reason. */
export const RECOMMENDED_ACTIONS: Readonly<Record<QuarantineReason, string>> = Object.freeze({
  QUARANTINE_CONTRACT_DESTINATION:
    "Do not credit. Hold the funds and return them to the sender under your refund policy.",
  QUARANTINE_INVALID_DESTINATION:
    "Do not credit. The destination could not be parsed; escalate for manual review.",
  QUARANTINE_CONTRACT_SENDER:
    "Review before crediting. Confirm where a refund would go: a contract sender may not receive it like a classic account.",
  QUARANTINE_INVALID_MEMO_ID:
    "Hold. The memo ID is malformed or above the uint64 range. Ask the sender.",
  QUARANTINE_UNROUTABLE_MEMO:
    "Hold. The memo cannot be mapped to a routing ID. Ask the sender.",
  QUARANTINE_NO_ROUTING_ID:
    "Hold. Ask the sender for the memo. Run the SEP-0029 check if your account requires a memo.",
});

/**
 * Maps a routing result to a quarantine reason, or `null` when the deposit is
 * routable and can be credited to the user matching `routingId`.
 *
 * Never throws; tolerates results with missing `warnings`.
 */
export function quarantineReason(result: RoutingResult): QuarantineReason | null {
  const codes = new Set((result.warnings ?? []).map((w) => w.code));

  if (codes.has("INVALID_DESTINATION")) return "QUARANTINE_CONTRACT_DESTINATION";
  if (result.destinationError) return "QUARANTINE_INVALID_DESTINATION";
  if (codes.has("CONTRACT_SENDER_DETECTED")) return "QUARANTINE_CONTRACT_SENDER";
  if (codes.has("MEMO_ID_INVALID_FORMAT")) return "QUARANTINE_INVALID_MEMO_ID";
  if (codes.has("MEMO_TEXT_UNROUTABLE") || codes.has("UNSUPPORTED_MEMO_TYPE")) {
    return "QUARANTINE_UNROUTABLE_MEMO";
  }
  if (result.routingId === null || result.routingId === undefined || codes.has("MISSING_REQUIRED_MEMO")) {
    return "QUARANTINE_NO_ROUTING_ID";
  }
  return null;
}

/** The outcome of {@link decideDeposit}. */
export type DepositDecision =
  | {
      action: "credit";
      baseAccount: string;
      /** Decimal string; safe above 2^53 - 1. */
      routingId: string;
      /**
       * Non-blocking warning codes (e.g. `NON_CANONICAL_ADDRESS`). The
       * deposit is routable, but you may want to log these.
       */
      flags: string[];
    }
  | {
      action: "quarantine";
      reason: QuarantineReason;
      recommendedAction: string;
      baseAccount: string | null;
      flags: string[];
    };

/**
 * Turns a routing result into a credit-or-quarantine decision.
 *
 * ```ts
 * const decision = decideDeposit(extractRouting({ destination, memoType, memoValue, sourceAccount }));
 * if (decision.action === "credit") ledger.credit(decision.routingId, amount);
 * else suspense.hold(tx, decision.reason);
 * ```
 */
export function decideDeposit(result: RoutingResult): DepositDecision {
  const reason = quarantineReason(result);
  const flags = (result.warnings ?? []).map((w) => w.code);

  if (reason !== null) {
    return {
      action: "quarantine",
      reason,
      recommendedAction: RECOMMENDED_ACTIONS[reason],
      baseAccount: result.destinationBaseAccount ?? null,
      flags,
    };
  }

  return {
    action: "credit",
    baseAccount: result.destinationBaseAccount as string,
    routingId: routingIdToJSON(result.routingId) as string,
    flags,
  };
}
