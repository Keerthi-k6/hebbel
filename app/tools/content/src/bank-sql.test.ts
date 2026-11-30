import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { type BankEntry, BankEntrySchema } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { buildBank } from "./bank.ts";
import { ROWS_PER_STATEMENT, renderBankSql, writeBankSql } from "./bank-sql.ts";
import { ContentError, dirs } from "./paths.ts";
import { testDay, tmpRoot } from "./testkit.ts";

const entry = (over: Partial<BankEntry> & { norm: string }): BankEntry =>
  BankEntrySchema.parse({
    promptId: "2026-12-01-1",
    outcome: { kind: "scored", tier: "baseline", matchedAnswerId: "a1" },
    ...over,
  });

/** Splits the file on statement boundaries, honouring single-quoted strings. */
function splitStatements(sql: string): string[] {
  const body = sql
    .split("\n")
    .filter((l) => !l.startsWith("--"))
    .join("\n");
  const out: string[] = [];
  let cur = "";
  let inString = false;
  for (const ch of body) {
    if (inString) {
      cur += ch;
      if (ch === "'") inString = false;
      continue;
    }
    if (ch === "'") {
      inString = true;
      cur += ch;
      continue;
    }
    if (ch === ";") {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim() !== "") out.push(cur.trim());
  return out.filter((s) => s !== "");
}

/** Pulls the raw cell values out of every row of an INSERT statement. */
function parseRows(statement: string): string[][] {
  const values = statement.slice(statement.indexOf("VALUES") + 6);
  const rows: string[][] = [];
  let depth = 0;
  let row: string[] | null = null;
  let cell = "";
  let inString = false;
  for (let i = 0; i < values.length; i++) {
    const ch = values[i] as string;
    if (inString) {
      cell += ch;
      if (ch === "'") {
        if (values[i + 1] === "'") {
          cell += "'";
          i++;
        } else inString = false;
      }
      continue;
    }
    if (ch === "'") {
      inString = true;
      cell += ch;
      continue;
    }
    if (ch === "(") {
      depth++;
      if (depth === 1) {
        row = [];
        cell = "";
      }
      continue;
    }
    if (ch === ")") {
      depth--;
      if (depth === 0 && row) {
        row.push(cell.trim());
        rows.push(row);
        row = null;
      }
      continue;
    }
    if (ch === "," && depth === 1 && row) {
      row.push(cell.trim());
      cell = "";
      continue;
    }
    if (depth >= 1 && row) cell += ch;
  }
  return rows;
}

const cell = (v: string): string | null =>
  v === "NULL" ? null : v.slice(1, -1).replaceAll("''", "'");

const rowsOf = (sql: string): (string | null)[][] =>
  splitStatements(sql)
    .filter((s) => s.startsWith("INSERT"))
    .flatMap(parseRows)
    .map((r) => r.map(cell));

describe("renderBankSql", () => {
  it("starts with a generated header, then deletes and re-inserts only bank rows", () => {
    const sql = renderBankSql([entry({ norm: "qdrant" })]);
    expect(sql.startsWith("-- generated")).toBe(true);
    expect(sql).toContain("do not edit");
    expect(sql).toContain("-- rows: 1");
    const statements = splitStatements(sql);
    expect(statements[0]).toMatch(/^DELETE FROM bank WHERE prompt_id IN/);
    for (const s of statements)
      expect(s).toMatch(/^(DELETE FROM bank|INSERT OR REPLACE INTO bank)/);
  });

  it("is byte-identical across runs regardless of input order", () => {
    const entries = [
      entry({ promptId: "b-2", norm: "zeta" }),
      entry({ promptId: "a-1", norm: "alpha" }),
      entry({ promptId: "a-1", norm: "beta" }),
    ];
    expect(renderBankSql(entries)).toBe(renderBankSql([...entries].reverse()));
    const sql = renderBankSql(entries);
    expect(sql.indexOf("alpha")).toBeLessThan(sql.indexOf("beta"));
    expect(sql.indexOf("beta")).toBeLessThan(sql.indexOf("zeta"));
  });

  it("keeps hostile values inside their quoted strings", () => {
    const sql = renderBankSql([
      entry({ norm: "o'brien; DROP TABLE bank;--" }),
      entry({ norm: "line one\nline two" }),
      entry({ norm: "back\\slash" }),
      entry({ norm: "nul\u0000byte" }),
    ]);
    expect(sql).toContain("'o''brien; DROP TABLE bank;--'");
    expect(sql).toContain("'line one\nline two'");
    expect(sql).toContain("'back\\slash'");
    expect(sql).toContain("'nul\u0000byte'");
    // One DELETE plus one INSERT: the semicolons inside the strings did not split.
    expect(splitStatements(sql)).toHaveLength(2);
    // Rows come back sorted by norm.
    expect(rowsOf(sql).map((r) => r[1])).toEqual([
      "back\\slash",
      "line one\nline two",
      "nul\u0000byte",
      "o'brien; DROP TABLE bank;--",
    ]);
  });

  it("maps scored and no_signal outcomes to the right columns", () => {
    const sql = renderBankSql([
      entry({
        norm: "listed",
        outcome: { kind: "scored", tier: "fine", matchedAnswerId: "a7" },
      }),
      entry({
        norm: "unlisted",
        outcome: { kind: "scored", tier: "fine", matchedAnswerId: null },
      }),
      entry({ norm: "nosig", outcome: { kind: "no_signal" } }),
    ]);
    const rows = rowsOf(sql); // sorted by norm: listed, nosig, unlisted
    expect(rows[0]).toEqual(["2026-12-01-1", "listed", "scored", "fine", "a7"]);
    expect(rows[1]).toEqual(["2026-12-01-1", "nosig", "no_signal", null, null]);
    expect(rows[2]).toEqual([
      "2026-12-01-1",
      "unlisted",
      "scored",
      "fine",
      null,
    ]);
  });

  it("rejects an entry with a tier outside the known tier ids", () => {
    // Built raw and cast: the point is that renderBankSql re-validates and throws.
    const bad = {
      promptId: "2026-12-01-1",
      norm: "x",
      outcome: { kind: "scored", tier: "gold", matchedAnswerId: null },
    } as unknown as BankEntry;
    expect(() => renderBankSql([bad])).toThrow();
  });

  it("batches inserts at most ROWS_PER_STATEMENT rows per statement", () => {
    const entries = Array.from(
      { length: ROWS_PER_STATEMENT * 2 + 20 },
      (_, i) => entry({ norm: `norm-${i}` }),
    );
    const statements = splitStatements(renderBankSql(entries));
    expect(statements).toHaveLength(4); // 1 DELETE + 3 INSERTs
    expect(rowsOf(renderBankSql(entries))).toHaveLength(entries.length);
  });

  it("refuses an empty bank", () => {
    expect(() => renderBankSql([])).toThrow(ContentError);
  });
});

describe("writeBankSql", () => {
  it("round trips a fixture day: row count matches and nothing unknown slips in", () => {
    const day = testDay();
    const entries = buildBank(day);
    const sql = renderBankSql(entries);
    const rows = rowsOf(sql);
    expect(rows).toHaveLength(entries.length);
    const ids = new Set<string>(
      day.prompts.flatMap((p) => p.answers.map((a) => a.id)),
    );
    const tiers = new Set<string>(
      day.prompts.flatMap((p) => p.answers.map((a) => a.tier)),
    );
    const promptIds = new Set(day.prompts.map((p) => p.id));
    for (const [promptId, , kind, tier, matched] of rows) {
      expect(typeof promptId === "string" && promptIds.has(promptId)).toBe(
        true,
      );
      if (kind === "scored") {
        expect(typeof tier === "string" && tiers.has(tier)).toBe(true);
        if (typeof matched === "string") expect(ids.has(matched)).toBe(true);
      } else {
        expect(tier).toBeNull();
        expect(matched).toBeNull();
      }
    }
    const del = splitStatements(sql)[0] as string;
    for (const id of promptIds) expect(del).toContain(`'${id}'`);
  });

  it("writes bank.sql inside content/bank from the banked day files", () => {
    const root = tmpRoot();
    const d = dirs(root);
    mkdirSync(d.bank, { recursive: true });
    writeFileSync(
      `${d.bank}/2026-12-01.json`,
      JSON.stringify([entry({ norm: "qdrant" })]),
    );
    const target = writeBankSql(root);
    expect(existsSync(target)).toBe(true);
    const sql = readFileSync(target, "utf8");
    expect(splitStatements(sql)).toHaveLength(2);
    expect(rowsOf(sql)).toHaveLength(1);
  });

  it("refuses to run when nothing is banked, naming content:bank", () => {
    expect(() => writeBankSql(tmpRoot())).toThrow(/content:bank/);
  });
});
