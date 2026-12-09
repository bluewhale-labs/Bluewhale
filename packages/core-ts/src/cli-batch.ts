import type { RoutingInput } from "./routing/types";
import type { ReconcileReport } from "./routing/reconcile";

/** Output formats understood by `stellar-route --batch`. */
export type BatchFormat = "json" | "table" | "csv";

function str(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v);
  return s === "" ? null : s;
}

function toInput(rec: Record<string, unknown>): RoutingInput {
  const get = (...keys: string[]): unknown => {
    for (const k of keys) {
      for (const actual of Object.keys(rec)) {
        if (actual.toLowerCase() === k.toLowerCase()) return rec[actual];
      }
    }
    return undefined;
  };
  const memoValue = str(get("memo", "memoValue", "memo_value"));
  const memoType = str(get("memoType", "memo_type", "type")) ?? (memoValue === null ? "none" : "id");
  return {
    destination: (str(get("destination", "dest", "address")) ?? "") as string,
    memoType: memoType.toLowerCase(),
    memoValue,
    sourceAccount: str(get("sourceAccount", "source_account", "source", "from")),
  };
}

/** Minimal RFC 4180 CSV reader (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

/**
 * Reads deposits from a JSON array, NDJSON, or CSV (header row required;
 * columns: destination, memo_type, memo, source). The format is detected from
 * the first non-blank character. Throws a descriptive Error on malformed input.
 */
export function parseBatchInput(text: string): RoutingInput[] {
  const body = text.trim();
  if (body === "") return [];

  if (body.startsWith("[")) {
    const data: unknown = JSON.parse(body);
    if (!Array.isArray(data)) throw new Error("Batch JSON must be an array");
    return data.map((d) => toInput((d ?? {}) as Record<string, unknown>));
  }

  if (body.startsWith("{")) {
    return body
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line, i) => {
        try {
          return toInput(JSON.parse(line) as Record<string, unknown>);
        } catch {
          throw new Error(`Invalid JSON on line ${i + 1}`);
        }
      });
  }

  const [header, ...rows] = parseCsv(body);
  return rows.map((cells) => {
    const rec: Record<string, unknown> = {};
    header.forEach((name, idx) => {
      rec[name.trim()] = cells[idx];
    });
    return toInput(rec);
  });
}

interface Row {
  index: number;
  destination: string;
  action: string;
  reason: string;
  routingId: string;
  baseAccount: string;
  flags: string;
}

function rowsOf(report: ReconcileReport): Row[] {
  return report.items.map((item) => {
    const d = item.decision;
    return {
      index: item.index,
      destination: String(item.input.destination ?? ""),
      action: d.action,
      reason: d.action === "quarantine" ? d.reason : "",
      routingId: d.action === "credit" ? d.routingId : "",
      baseAccount: d.baseAccount ?? "",
      flags: d.flags.join("|"),
    };
  });
}

function csvCell(v: string | number): string {
  const s = String(v);
  return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.split('"').join('""')}"` : s;
}

/** Renders a reconcile report as JSON, an aligned text table, or CSV. */
export function formatBatchReport(report: ReconcileReport, format: BatchFormat): string {
  const rows = rowsOf(report);

  if (format === "json") {
    return JSON.stringify({ rows, summary: report.summary }, null, 2);
  }

  const cols: (keyof Row)[] = ["index", "action", "reason", "routingId", "baseAccount", "flags"];

  if (format === "csv") {
    const head = ["index", "destination", ...cols.slice(1)].join(",");
    const body = rows.map((r) =>
      ["index", "destination", ...cols.slice(1)].map((c) => csvCell(r[c as keyof Row])).join(",")
    );
    return [head, ...body].join("\n");
  }

  const short = (s: string): string => (s.length > 20 ? `${s.slice(0, 8)}…${s.slice(-8)}` : s);
  const table = [cols.map(String), ...rows.map((r) => cols.map((c) => short(String(r[c]))))];
  const widths = cols.map((_, i) => Math.max(...table.map((t) => t[i].length)));
  const lines = table.map((t) => t.map((cell, i) => cell.padEnd(widths[i])).join("  ").trimEnd());
  const s = report.summary;
  lines.splice(1, 0, widths.map((w) => "-".repeat(w)).join("  "));
  lines.push("", `${s.total} deposits: ${s.credited} credited, ${s.quarantined} quarantined`);
  for (const [reason, n] of Object.entries(s.byReason)) lines.push(`  ${reason}: ${n}`);
  return lines.join("\n");
}
