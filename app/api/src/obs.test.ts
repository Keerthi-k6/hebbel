import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { logEvent, routePattern, stageOf } from "./obs";

/** Captures every console.log and console.error call as one string per call. */
const capture = (): { lines: string[]; restore: () => void } => {
  const lines: string[] = [];
  const push = (...args: unknown[]) => {
    lines.push(args.map((a) => String(a)).join(" "));
  };
  const log = vi.spyOn(console, "log").mockImplementation(push);
  const err = vi.spyOn(console, "error").mockImplementation(push);
  return {
    lines,
    restore: () => {
      log.mockRestore();
      err.mockRestore();
    },
  };
};

describe("logEvent", () => {
  it("writes one JSON line with exactly the allowlisted fields", () => {
    const cap = capture();
    try {
      logEvent({
        event: "answer",
        route: "/api/v1/answer",
        status: 200,
        ms: 12,
        dayId: "2026-12-01",
        promptId: "p1",
        stage: "judge",
        provider: "groq",
        model: "m1",
        judgeMs: 9,
      });
    } finally {
      cap.restore();
    }
    expect(cap.lines).toHaveLength(1);
    const line = cap.lines[0] ?? "";
    expect(JSON.parse(line)).toEqual({
      event: "answer",
      route: "/api/v1/answer",
      status: 200,
      ms: 12,
      dayId: "2026-12-01",
      promptId: "p1",
      stage: "judge",
      provider: "groq",
      model: "m1",
      judgeMs: 9,
    });
  });

  it("drops any key outside the allowlist (allowlist, not blocklist)", () => {
    const cap = capture();
    try {
      logEvent({
        event: "request",
        route: "/api/v1/answer",
        status: 200,
        ms: 1,
        answer_text: "canary-zq81",
        session_id: "canary-session-zq81",
        "cf-connecting-ip": "203.0.113.81",
        "user-agent": "canary-agent-zq81",
        note: "canary-note-zq81",
      } as unknown as Parameters<typeof logEvent>[0]);
    } finally {
      cap.restore();
    }
    expect(cap.lines).toHaveLength(1);
    const dropped = cap.lines[0] ?? "";
    expect(dropped).not.toContain("canary");
    expect(JSON.parse(dropped)).toEqual({
      event: "request",
      route: "/api/v1/answer",
      status: 200,
      ms: 1,
    });
  });

  it("writes a stats line with the closed field set and drops anything else", () => {
    const cap = capture();
    try {
      logEvent({
        event: "stats",
        route: "/api/v1/stats/:dayId",
        status: 200,
        ms: 4,
        dayId: "2026-12-01",
        players: 350,
        percentile: 62.5,
        session_hash: "canary-hash-zq81",
        mostCommon: "canary-answer-zq81",
      } as unknown as Parameters<typeof logEvent>[0]);
    } finally {
      cap.restore();
    }
    expect(cap.lines).toHaveLength(1);
    const line = cap.lines[0] ?? "";
    expect(line).not.toContain("canary");
    expect(JSON.parse(line)).toEqual({
      event: "stats",
      route: "/api/v1/stats/:dayId",
      status: 200,
      ms: 4,
      dayId: "2026-12-01",
    });
  });

  it("omits undefined optional fields instead of writing nulls", () => {
    const cap = capture();
    try {
      logEvent({
        event: "answer",
        route: "/api/v1/answer",
        status: 200,
        ms: 3,
        dayId: "2026-12-01",
        promptId: "p1",
        stage: "no_signal",
        reason: "unrecognised",
      });
    } finally {
      cap.restore();
    }
    const omitted = cap.lines[0] ?? "";
    expect(JSON.parse(omitted)).toEqual({
      event: "answer",
      route: "/api/v1/answer",
      status: 200,
      ms: 3,
      dayId: "2026-12-01",
      promptId: "p1",
      stage: "no_signal",
      reason: "unrecognised",
    });
  });
});

describe("routePattern", () => {
  it("maps paths to route patterns and never echoes a raw path", () => {
    expect(routePattern("/api/v1/answer")).toBe("/api/v1/answer");
    expect(routePattern("/api/v1/timeout")).toBe("/api/v1/timeout");
    expect(routePattern("/api/v1/report")).toBe("/api/v1/report");
    expect(routePattern("/api/v1/health")).toBe("/api/v1/health");
    expect(routePattern("/api/v1/day/today")).toBe("/api/v1/day/today");
    expect(routePattern("/api/v1/day/2026-12-01")).toBe("/api/v1/day/:dayId");
    expect(routePattern("/api/v1/stats/2026-12-01")).toBe(
      "/api/v1/stats/:dayId",
    );
    expect(routePattern("/og/strip.svg")).toBe("/og/strip.svg");
  });

  it("sends unknown and overlong paths to unmatched, so player input never lands in the log", () => {
    expect(routePattern("/canary-zq81")).toBe("unmatched");
    expect(routePattern("/api/v1/day/canary-zq81/extra")).toBe("unmatched");
    expect(routePattern("/api/v1/answer/junk")).toBe("unmatched");
    expect(routePattern("/api/v1/stats")).toBe("unmatched");
    expect(routePattern("/api/v1/stats/canary-zq81/extra")).toBe("unmatched");
    expect(routePattern("/api/v1/unknown")).toBe("unmatched");
    expect(routePattern("/api/v1")).toBe("unmatched");
  });
});

describe("stageOf", () => {
  it("folds alias into exact and keeps the other stages", () => {
    expect(stageOf("exact")).toBe("exact");
    expect(stageOf("alias")).toBe("exact");
    expect(stageOf("fuzzy")).toBe("fuzzy");
    expect(stageOf("cache")).toBe("cache");
    expect(stageOf("bank")).toBe("bank");
    expect(stageOf("judge")).toBe("judge");
  });
});

describe("ops/queries.sql", () => {
  const sql = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "..", "ops", "queries.sql"),
    "utf8",
  );
  const statements = sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  it("holds read-only statements only: every statement begins with SELECT", () => {
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement.startsWith("SELECT")).toBe(true);
    }
  });

  it("selects no norm, note or session_hash values, only counts and dates", () => {
    for (const statement of statements) {
      const lower = statement.toLowerCase();
      expect(lower).not.toContain("norm");
      expect(lower).not.toContain("note");
      expect(lower).not.toContain("session_hash");
    }
  });
});
