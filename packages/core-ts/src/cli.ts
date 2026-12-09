#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { Command } from "commander";
import { extractRouting } from "./routing/extract";
import { stringifyRoutingResult } from "./routing/result";
import { decideDeposit } from "./routing/quarantine";
import { reconcileDeposits } from "./routing/reconcile";
import { formatBatchReport, parseBatchInput, type BatchFormat } from "./cli-batch";
import type { RoutingInput } from "./routing/types";

const program = new Command();

program
  .name("stellar-route")
  .description(
    "Debug Stellar deposit routing: test a destination address + memo combination, decide credit vs quarantine, or reconcile a whole file of deposits."
  )
  .option("--dest <address>", "Destination Stellar address (G... or M...)")
  .option("--memo <value>", "Memo value (e.g. a MEMO_ID or MEMO_TEXT value)")
  .option("--type <type>", "Memo type: none, id, text, hash, return", "none")
  .option("--source <address>", "Source account (a C... sender is quarantined)")
  .option("--decide", "Also print the credit/quarantine decision for a single deposit")
  .option("--batch <file>", "Reconcile many deposits from a JSON array, NDJSON or CSV file ('-' for stdin)")
  .option("--format <format>", "Batch output format: json, table, csv", "json")
  .option("--fail-on-quarantine", "Exit with code 2 when any deposit is quarantined (for CI/cron)")
  .parse(process.argv);

const opts = program.opts();

function fail(error: unknown): void {
  // Keep the historical output: "Error: <message>" for Errors, and the bare
  // generic sentence for anything else that was thrown.
  console.error(error instanceof Error ? `Error: ${error.message}` : "An unknown error occurred.");
  process.exitCode = 1;
}

try {
  if (opts.batch) {
    if (!["json", "table", "csv"].includes(opts.format)) {
      throw new Error(`Unknown --format '${opts.format}' (use json, table or csv)`);
    }
    const text = readFileSync(opts.batch === "-" ? 0 : opts.batch, "utf8");
    const report = reconcileDeposits(parseBatchInput(text));
    console.log(formatBatchReport(report, opts.format as BatchFormat));
    if (opts.failOnQuarantine && report.summary.quarantined > 0) process.exitCode = 2;
  } else if (!opts.dest) {
    throw new Error("required option '--dest <address>' (or --batch <file>) not specified");
  } else {
    const input: RoutingInput = {
      destination: opts.dest,
      memoType: opts.type,
      memoValue: opts.memo ?? null,
      sourceAccount: opts.source ?? null,
    };
    const result = extractRouting(input);
    if (opts.decide) {
      const decision = decideDeposit(result);
      console.log(JSON.stringify({ result: JSON.parse(stringifyRoutingResult(result)), decision }, null, 2));
      if (opts.failOnQuarantine && decision.action === "quarantine") process.exitCode = 2;
    } else {
      console.log(stringifyRoutingResult(result, 2));
    }
  }
} catch (error) {
  fail(error);
}
