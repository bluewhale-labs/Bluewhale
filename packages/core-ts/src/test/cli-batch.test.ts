import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatBatchReport, parseBatchInput, parseCsv } from "../cli-batch";
import { reconcileDeposits } from "../routing/reconcile";

const G = "GAYCUYT553C5LHVE2XPW5GMEJT4BXGM7AHMJWLAPZP53KJO7EIQADRSI";
const M = "MAYCUYT553C5LHVE2XPW5GMEJT4BXGM7AHMJWLAPZP53KJO7EIQACAAAAAAAAAAAFLKXQ";

describe("parseBatchInput", () => {
  it("reads a JSON array with aliased keys", () => {
    const out = parseBatchInput(JSON.stringify([{ dest: G, type: "id", memo: 5 }, { address: M }]));
    expect(out[0]).toEqual({ destination: G, memoType: "id", memoValue: "5", sourceAccount: null });
    expect(out[1]).toEqual({ destination: M, memoType: "none", memoValue: null, sourceAccount: null });
  });

  it("reads NDJSON and reports the bad line number", () => {
    expect(parseBatchInput(`{"destination":"${G}"}\n\n{"destination":"${M}"}`)).toHaveLength(2);
    expect(() => parseBatchInput('{"destination":"x"}\n{oops')).toThrow("Invalid JSON on line 2");
  });

  it("reads CSV with quotes, CRLF and a default memo type", () => {
    const csv = `destination,memo,source\r\n${G},"1,2",\r\n${M},,\r\n`;
    const out = parseBatchInput(csv);
    expect(out[0]).toMatchObject({ destination: G, memoValue: "1,2", memoType: "id" });
    expect(out[1]).toMatchObject({ destination: M, memoValue: null, memoType: "none" });
  });

  it("handles empty input, non-arrays and null records", () => {
    expect(parseBatchInput("  \n ")).toEqual([]);
    expect(parseBatchInput("[null]")[0].destination).toBe("");
    expect(parseCsv('a,"b ""q"""\n1,2')).toEqual([["a", 'b "q"'], ["1", "2"]]);
  });
});

describe("formatBatchReport", () => {
  const report = reconcileDeposits(
    parseBatchInput(JSON.stringify([{ dest: G, type: "id", memo: "9" }, { dest: G }, { dest: "bad,\"addr" }]))
  );

  it("renders json with rows and summary", () => {
    const parsed = JSON.parse(formatBatchReport(report, "json"));
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toMatchObject({ action: "credit", routingId: "9" });
    expect(parsed.summary).toMatchObject({ total: 3, credited: 1, quarantined: 2 });
  });

  it("renders an aligned table with a summary", () => {
    const table = formatBatchReport(report, "table");
    expect(table).toContain("3 deposits: 1 credited, 2 quarantined");
    expect(table).toContain("QUARANTINE_NO_ROUTING_ID: 1");
    expect(table).toContain("…");
  });

  it("renders csv and escapes special characters", () => {
    const csv = formatBatchReport(report, "csv");
    expect(csv.split("\n")[0]).toBe("index,destination,action,reason,routingId,baseAccount,flags");
    expect(csv).toContain('"bad,""addr"');
  });
});

describe("stellar-route --batch", () => {
  const originalArgv = process.argv;
  let log: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  let file: string;

  beforeEach(() => {
    log = vi.spyOn(console, "log").mockImplementation(() => {});
    error = vi.spyOn(console, "error").mockImplementation(() => {});
    process.exitCode = undefined;
    file = join(mkdtempSync(join(tmpdir(), "bw-")), "deposits.json");
    writeFileSync(file, JSON.stringify([{ dest: G, type: "id", memo: "1" }, { dest: G }]));
  });
  afterEach(() => {
    process.argv = originalArgv;
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });

  async function run(...args: string[]) {
    process.argv = ["node", "stellar-route", ...args];
    vi.resetModules();
    await import("../cli");
  }

  it("prints a json report", async () => {
    await run("--batch", file);
    expect(JSON.parse(log.mock.calls[0][0] as string).summary.total).toBe(2);
    expect(process.exitCode).toBeUndefined();
  });

  it("exits 2 with --fail-on-quarantine", async () => {
    await run("--batch", file, "--format", "table", "--fail-on-quarantine");
    expect(process.exitCode).toBe(2);
  });

  it("rejects unknown formats and missing files", async () => {
    await run("--batch", file, "--format", "xml");
    expect(error).toHaveBeenCalledWith("Error: Unknown --format 'xml' (use json, table or csv)");
    expect(process.exitCode).toBe(1);
    process.exitCode = undefined;
    await run("--batch", "/nonexistent/file.json");
    expect(process.exitCode).toBe(1);
  });

  it("requires --dest or --batch", async () => {
    await run();
    expect(process.exitCode).toBe(1);
    expect(String(error.mock.calls[0][0])).toContain("--dest");
  });

  it("prints a decision with --decide and honours --source", async () => {
    await run("--dest", G, "--decide", "--fail-on-quarantine");
    const out = JSON.parse(log.mock.calls[0][0] as string);
    expect(out.decision).toMatchObject({ action: "quarantine", reason: "QUARANTINE_NO_ROUTING_ID" });
    expect(process.exitCode).toBe(2);
  });

  it("credits a routable single deposit with --decide", async () => {
    await run("--dest", G, "--type", "id", "--memo", "77", "--decide", "--fail-on-quarantine");
    const out = JSON.parse(log.mock.calls[0][0] as string);
    expect(out.decision).toMatchObject({ action: "credit", routingId: "77" });
    expect(process.exitCode).toBeUndefined();
  });
});
