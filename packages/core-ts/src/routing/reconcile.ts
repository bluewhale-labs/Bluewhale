import { extractRouting } from "./extract";
import type { RoutingInput, RoutingResult } from "./types";
import { decideDeposit, type DepositDecision } from "./quarantine";

/** One reconciled deposit in a batch. */
export interface ReconciledDeposit {
  /** Position in the input array. */
  index: number;
  input: RoutingInput;
  /** `null` only when `extractRouting` threw (non-string destination). */
  result: RoutingResult | null;
  decision: DepositDecision;
  /** Present when the input was rejected before routing. */
  error?: string;
}

export interface ReconcileSummary {
  total: number;
  credited: number;
  quarantined: number;
  /** Count per quarantine reason. */
  byReason: Record<string, number>;
  /** Count per warning code across all deposits. */
  byWarning: Record<string, number>;
  /** Credited deposits per `baseAccount:routingId` key, to spot duplicates. */
  creditsByRoute: Record<string, number>;
}

export interface ReconcileReport {
  items: ReconciledDeposit[];
  summary: ReconcileSummary;
}

/**
 * Routes and decides a whole batch of deposits in one call. One bad row never
 * aborts the batch: a row whose destination is not even a string is reported
 * as a quarantined item with `error` set, and every other row is processed.
 * Output order matches input order.
 */
export function reconcileDeposits(inputs: readonly RoutingInput[]): ReconcileReport {
  const items: ReconciledDeposit[] = [];
  const summary: ReconcileSummary = {
    total: inputs.length,
    credited: 0,
    quarantined: 0,
    byReason: {},
    byWarning: {},
    creditsByRoute: {},
  };

  inputs.forEach((input, index) => {
    let result: RoutingResult | null = null;
    let decision: DepositDecision;
    let error: string | undefined;

    try {
      result = extractRouting(input);
      decision = decideDeposit(result);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      decision = {
        action: "quarantine",
        reason: "QUARANTINE_INVALID_DESTINATION",
        recommendedAction: "Do not credit. The input could not be processed; escalate for manual review.",
        baseAccount: null,
        flags: [],
      };
    }

    if (decision.action === "credit") {
      summary.credited++;
      const key = `${decision.baseAccount}:${decision.routingId}`;
      summary.creditsByRoute[key] = (summary.creditsByRoute[key] ?? 0) + 1;
    } else {
      summary.quarantined++;
      summary.byReason[decision.reason] = (summary.byReason[decision.reason] ?? 0) + 1;
    }
    for (const code of decision.flags) {
      summary.byWarning[code] = (summary.byWarning[code] ?? 0) + 1;
    }

    items.push({ index, input, result, decision, ...(error ? { error } : {}) });
  });

  return { items, summary };
}
