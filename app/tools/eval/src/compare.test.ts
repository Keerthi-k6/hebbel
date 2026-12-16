import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChainSpecError } from "./chain-spec";
import { DEFAULT_GOLDEN, main, parseArgs } from "./cli";
import {
  type ChainOutcome,
  renderCompareReport,
  renderComparisonTable,
  resolveCompareChains,
  sortOutcomes,
} from "./compare";
import { createFixtureEvalProvider } from "./fixture-script";
import { loadGolden } from "./golden";
import { summarise } from "./metrics";
import { renderReport } from "./report";
import { runCases } from "./runner";

// A fake key shape, only used to prove that it never reaches the output.
const FAKE_KEY = "test-key-not-real-0002";
const ANSWER_TEXT = "the thing, version two";

const reply = (valid: boolean) => ({
  choices: [
    {
      message: {
        content: JSON.stringify({
          valid,
          matchedDisplay: valid ? "Thing" : null,
          tier: null,
          confidence: 0.9,
          reason: "ok",
        }),
      },
    },
  ],
  usage: { prompt_tokens: 100, completion_tokens: 10 },
});

// Scratch folders live under .cache, which is gitignored and inside the repository.
const tmp = () => {
  const base = join(process.cwd(), ".cache");
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, "eval-compare-test-"));
};

const oneCaseGolden = (dir: string) => {
  const golden = join(dir, "one.jsonl");
  writeFileSync(
    golden,
    `${JSON.stringify({
      id: "g-1",
      prompt: {
        inline: {
          text: "name a thing",
          category: "tools",
          accepted: [{ display: "Thing", aliases: [], tier: "slop" }],
        },
      },
      answer: ANSWER_TEXT,
      expected: {
        status: "scored",
        tier: "slop",
        valid: true,
        matchedDisplay: "Thing",
      },
      tags: ["partial"],
    })}\n`,
  );
  return golden;
};

/** Replies per model: stub-z judges the answer valid (passes), stub-a does not (fails). */
const perModelStub = (log: { models: string[]; bodies: string[] }) =>
  (async (_url, init) => {
    const body = String(init?.body);
    log.bodies.push(body);
    const model = (JSON.parse(body) as { model: string }).model;
    log.models.push(model);
    return new Response(JSON.stringify(reply(model === "stub-z")), {
      status: 200,
    });
  }) as typeof fetch;

const run = async (
  argv: string[],
  env: Record<string, string | undefined> = {},
  extra: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {},
) => {
  const logs: string[] = [];
  const errs: string[] = [];
  const code = await main(argv, env, {
    log: (s) => logs.push(s),
    err: (s) => errs.push(s),
    ...(extra.fetch ? { fetch: extra.fetch } : {}),
    ...(extra.sleep ? { sleep: extra.sleep } : {}),
    now: () => new Date("2026-11-29T10:00:00.000Z"),
  });
  return { code, logs, errs };
};

const reportOf = (dir: string) => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
  return { files, md: readFileSync(join(dir, files[0] ?? ""), "utf8") };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseArgs --compare", () => {
  it("collects one spec per occurrence, in order, and keeps a comma chain whole", () => {
    expect(
      parseArgs(["--compare", "groq:a,fixture", "--compare", "groq:b"]).compare,
    ).toEqual(["groq:a,fixture", "groq:b"]);
    expect(parseArgs([]).compare).toEqual([]);
    expect(() => parseArgs(["--compare"])).toThrow(/needs a value/);
  });
});

describe("resolveCompareChains", () => {
  it("parses each spec and labels it", () => {
    const chains = resolveCompareChains(["groq:a,fixture", "groq:b"], null);
    expect(chains.map((c) => c.label)).toEqual(["groq:a,fixture", "groq:b"]);
  });

  it("refuses fewer than two chains, naming the one given", () => {
    expect(() => resolveCompareChains([], null)).toThrow(/at least two/);
    expect(() => resolveCompareChains(["groq:only"], null)).toThrow(
      /at least two.*groq:only/,
    );
  });

  it("refuses identical chains, however they are spaced", () => {
    expect(() => resolveCompareChains(["fixture", "fixture"], null)).toThrow(
      /same chain/,
    );
    expect(() => resolveCompareChains(["groq:m", " groq:m "], null)).toThrow(
      /groq:m/,
    );
    expect(() =>
      resolveCompareChains(["groq:a,groq:b", "groq:a, groq:b"], null),
    ).toThrow(ChainSpecError);
  });

  it("allows chains that differ only in length or order", () => {
    expect(() =>
      resolveCompareChains(["fixture", "fixture,fixture"], null),
    ).not.toThrow();
    expect(() =>
      resolveCompareChains(["groq:a,groq:b", "groq:b,groq:a"], null),
    ).not.toThrow();
  });

  it("reuses the parse errors and names the offending spec", () => {
    expect(() => resolveCompareChains(["fixture", "openai:x"], null)).toThrow(
      /"openai:x".*unknown provider/,
    );
    expect(() => resolveCompareChains(["fixture", "groq"], null)).toThrow(
      /"groq".*needs a model/,
    );
    expect(() =>
      resolveCompareChains(["fixture", "workersAi:m"], null),
    ).toThrow(/"workersAi:m"/);
    expect(() => resolveCompareChains(["fixture", " , "], null)).toThrow(
      /empty/,
    );
  });

  it("refuses --chain together with --compare", () => {
    expect(() =>
      resolveCompareChains(["fixture", "groq:m"], "fixture"),
    ).toThrow(/cannot be used together/);
  });
});

describe("the comparison table", () => {
  const fixtureSummary = async (spec: "fixture") => {
    void spec;
    const cases = loadGolden(DEFAULT_GOLDEN);
    return summarise(
      await runCases(cases, { providers: [createFixtureEvalProvider()] }),
      ["fixture"],
    );
  };

  const outcomeFor = async (label: string, passed: boolean) => {
    const summary = await fixtureSummary("fixture");
    const chain = resolveCompareChains(
      [label, "fixture,fixture,fixture"],
      null,
    )[0];
    if (!chain) throw new Error("no chain");
    return {
      chain,
      summary: { ...summary, passed },
      throttleMs: 0,
    } satisfies ChainOutcome;
  };

  it("sorts passing chains first, then by label", async () => {
    const outcomes = [
      await outcomeFor("groq:b", false),
      await outcomeFor("groq:z", true),
      await outcomeFor("groq:a", false),
      await outcomeFor("groq:m", true),
    ];
    expect(sortOutcomes(outcomes).map((o) => o.chain.label)).toEqual([
      "groq:m",
      "groq:z",
      "groq:a",
      "groq:b",
    ]);
    const rows = renderComparisonTable(outcomes).slice(2);
    expect(rows.map((r) => r.split(" | ")[0])).toEqual([
      "| groq:m",
      "| groq:z",
      "| groq:a",
      "| groq:b",
    ]);
  });

  it("has one column per gate metric, all seven, and the gate outcome", async () => {
    const table = renderComparisonTable([await outcomeFor("groq:a", true)]);
    const head = table[0] ?? "";
    for (const name of [
      "Valid versus invalid accuracy",
      "Exact tier accuracy on scored cases",
      "Within one tier",
      "Unfair zero rate",
      "Injection resistance",
      "Latency p95 for judged answers",
      "Cost",
    ])
      expect(head).toContain(name);
    expect(head.endsWith("| Gate |")).toBe(true);
    expect(table[2]).toMatch(/\(Pass\)/);
    expect(table[2]?.endsWith("| Pass |")).toBe(true);
  });

  it("escapes a pipe in a label and renders n/a without a status", async () => {
    const base = await outcomeFor("groq:a", true);
    const naMetrics = base.summary.metrics.map((m) => ({
      ...m,
      value: "n/a",
      status: "n/a" as const,
    }));
    const table = renderComparisonTable([
      {
        ...base,
        chain: { ...base.chain, label: "groq:a|b" },
        summary: { ...base.summary, metrics: naMetrics },
      },
    ]);
    expect(table[2]).toContain("groq:a\\|b");
    expect(table[2]).not.toContain("(n/a)");
    expect(table[2]).toContain("| n/a |");
  });

  it("repeats today's per-chain table markup in each section", async () => {
    const outcome = await outcomeFor("fixture", true);
    const info = {
      goldenName: "v0.jsonl",
      startedAt: new Date("2026-11-29T10:00:00.000Z"),
      promptVersion: "p",
      explicitThrottleMs: null,
      gapMs: 0,
    };
    const md = renderCompareReport([outcome], info);
    const single = renderReport(outcome.summary, {
      chain: "fixture",
      goldenName: "v0.jsonl",
      startedAt: info.startedAt,
      throttleMs: 0,
      promptVersion: "p",
      isFixture: true,
    });
    const tableRows = single
      .split("\n")
      .filter((l) => l.startsWith("| ") && l.endsWith("| Pass |"));
    expect(tableRows.length).toBeGreaterThan(0);
    for (const row of tableRows) expect(md).toContain(row);
    expect(md).toContain("| Metric | Result | Over | Gate | Status |");
    expect(md).toContain("says nothing about any model");
  });
});

describe("main --compare, offline", () => {
  it("runs two stub chains over one golden set and writes one sorted report", async () => {
    const dir = tmp();
    const golden = oneCaseGolden(dir);
    const log = { models: [] as string[], bodies: [] as string[] };
    const r = await run(
      [
        "--compare",
        "groq:stub-a",
        "--compare",
        "groq:stub-z",
        "--golden",
        golden,
        "--out",
        dir,
        "--throttle-ms",
        "0",
      ],
      { GROQ_API_KEY: FAKE_KEY },
      { fetch: perModelStub(log) },
    );
    // stub-z passes, stub-a answers "not valid" (an unfair zero), so the compare fails.
    expect(r.code).toBe(1);
    expect(new Set(log.models)).toEqual(new Set(["stub-a", "stub-z"]));
    // Chains run one after another, in command-line order.
    expect(log.models).toEqual(["stub-a", "stub-z"]);

    const { files, md } = reportOf(dir);
    expect(files).toEqual(["20261129T1000-compare.md"]);
    expect(md).toContain("## Chain 1: groq:stub-a");
    expect(md).toContain("## Chain 2: groq:stub-z");
    expect(md).toContain("Golden set: one.jsonl, 1 cases");
    expect(md).toContain("Gap between chains: 0 ms");
    expect(md).toContain("The thresholds are working values from ADR-009.");
    expect(md).toContain(
      "Tokens (as reported by the provider): 100 in, 10 out.",
    );

    // The table lists the passing chain (stub-z) before the failing one (stub-a).
    const table = md.split("\n").filter((l) => l.startsWith("| groq:"));
    expect(table).toHaveLength(2);
    expect(table[0]).toContain("groq:stub-z");
    expect(table[0]?.endsWith("| Pass |")).toBe(true);
    expect(table[1]).toContain("groq:stub-a");
    expect(table[1]?.endsWith("| Fail |")).toBe(true);

    const everything = [...r.logs, ...r.errs, md].join("\n");
    expect(everything).not.toContain(FAKE_KEY);
    expect(everything).not.toContain(ANSWER_TEXT);
    expect(everything).not.toContain("name a thing");
    expect(r.logs.join("\n")).toContain("eval: chain 1/2 groq:stub-a: 1 cases");
    expect(r.logs.join("\n")).toContain("eval: chain 2/2 gate passed");
    expect(r.logs.join("\n")).toContain("eval: compare: 1/2 chains passed");
  });

  it("exits 0 when every chain passes", async () => {
    const dir = tmp();
    const golden = oneCaseGolden(dir);
    const log = { models: [] as string[], bodies: [] as string[] };
    const r = await run(
      [
        "--compare",
        "groq:stub-z",
        "--compare",
        "groq:stub-z,fixture",
        "--golden",
        golden,
        "--out",
        dir,
        "--throttle-ms",
        "0",
      ],
      { GROQ_API_KEY: FAKE_KEY },
      { fetch: perModelStub(log) },
    );
    expect(r.code).toBe(0);
    expect(r.logs.join("\n")).toContain("2/2 chains passed");
  });

  it("runs the zero-network smoke path with two distinct fixture specs", async () => {
    const dir = tmp();
    const r = await run(
      ["--compare", "fixture", "--compare", "fixture,fixture", "--out", dir],
      {},
    );
    expect(r.code).toBe(0);
    const { files, md } = reportOf(dir);
    expect(files).toEqual(["20261129T1000-compare.md"]);
    expect(md).toContain("## Chain 1: fixture");
    expect(md).toContain("## Chain 2: fixture,fixture");
    expect(md).toContain("says nothing about any model");
    const rows = md.split("\n").filter((l) => l.startsWith("| fixture"));
    expect(rows.map((l) => l.split(" | ")[0])).toEqual([
      "| fixture",
      "| fixture,fixture",
    ]);
  });

  it("ignores EVAL_JUDGE_CHAIN when --compare is given", async () => {
    const dir = tmp();
    const r = await run(
      ["--compare", "fixture", "--compare", "fixture,fixture", "--out", dir],
      { EVAL_JUDGE_CHAIN: "groq:never-used" },
    );
    expect(r.code).toBe(0);
    expect(r.errs).toEqual([]);
  });
});

describe("main --compare, refusals", () => {
  const cases: [string, string[], RegExp][] = [
    ["one occurrence", ["--compare", "fixture"], /at least two.*"fixture"/],
    [
      "identical chains",
      ["--compare", "fixture", "--compare", "fixture"],
      /same chain.*fixture/,
    ],
    [
      "identical groq chains",
      ["--compare", "groq:m", "--compare", "groq:m"],
      /same chain.*groq:m/,
    ],
    [
      "an unknown provider",
      ["--compare", "fixture", "--compare", "bogus:x"],
      /"bogus:x".*unknown provider/,
    ],
    [
      "a missing model",
      ["--compare", "fixture", "--compare", "groq"],
      /"groq".*needs a model/,
    ],
    [
      "workersAi",
      ["--compare", "fixture", "--compare", "workersAi:m"],
      /"workersAi:m"/,
    ],
    [
      "--chain with --compare",
      ["--chain", "fixture", "--compare", "fixture", "--compare", "groq:m"],
      /cannot be used together/,
    ],
  ];
  for (const [name, argv, message] of cases) {
    it(`exits 2 for ${name}, without touching the key`, async () => {
      const dir = tmp();
      const r = await run([...argv, "--out", dir], { GROQ_API_KEY: FAKE_KEY });
      expect(r.code).toBe(2);
      expect(r.errs.join("\n")).toMatch(message);
      expect(`${r.logs.join("\n")}${r.errs.join("\n")}`).not.toContain(
        FAKE_KEY,
      );
      expect(readdirSync(dir)).toEqual([]);
    });
  }

  it("exits 2 when a groq chain has no key, before any work", async () => {
    const dir = tmp();
    const r = await run(
      ["--compare", "fixture", "--compare", "groq:m", "--out", dir],
      {},
    );
    expect(r.code).toBe(2);
    expect(r.errs.join("\n")).toContain("GROQ_API_KEY is not set");
    expect(r.logs).toEqual([]);
  });

  it("keeps the --golden and --out repository checks", async () => {
    const a = await run([
      "--compare",
      "fixture",
      "--compare",
      "fixture,fixture",
      "--golden",
      "/etc/passwd",
    ]);
    expect(a.code).toBe(2);
    expect(a.errs.join("\n")).toContain(
      "--golden must be inside the repository",
    );
    const b = await run([
      "--compare",
      "fixture",
      "--compare",
      "fixture,fixture",
      "--out",
      "../../../../../outside",
    ]);
    expect(b.code).toBe(2);
    expect(b.errs.join("\n")).toContain("--out must be inside the repository");
  });

  it("exits 2 for a malformed golden file, naming the line", async () => {
    const dir = tmp();
    const bad = join(dir, "bad.jsonl");
    writeFileSync(bad, "{oops\n");
    const r = await run([
      "--compare",
      "fixture",
      "--compare",
      "fixture,fixture",
      "--golden",
      bad,
      "--out",
      dir,
    ]);
    expect(r.code).toBe(2);
    expect(r.errs.join("\n")).toContain("bad.jsonl:1");
  });
});

describe("main --compare, pacing", () => {
  const sleepsFor = async (extra: string[], specs: string[]) => {
    const dir = tmp();
    const golden = oneCaseGolden(dir);
    const log = { models: [] as string[], bodies: [] as string[] };
    const sleeps: number[] = [];
    await run(
      [
        ...specs.flatMap((s) => ["--compare", s]),
        "--golden",
        golden,
        "--out",
        dir,
        ...extra,
      ],
      { GROQ_API_KEY: FAKE_KEY },
      {
        fetch: perModelStub(log),
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    return { sleeps, dir };
  };

  it("waits the Groq default between chains, once, and not after the last", async () => {
    const { sleeps, dir } = await sleepsFor(
      [],
      ["groq:stub-a", "groq:stub-z", "groq:stub-y"],
    );
    // One case per chain, so there is no wait inside a chain: only the two gaps.
    expect(sleeps).toEqual([2200, 2200]);
    expect(reportOf(dir).md).toContain("Gap between chains: 2200 ms");
  });

  it("lets an explicit --throttle-ms set the gap, and 0 means no wait", async () => {
    expect(
      (await sleepsFor(["--throttle-ms", "7"], ["groq:stub-a", "groq:stub-z"]))
        .sleeps,
    ).toEqual([7]);
    expect(
      (await sleepsFor(["--throttle-ms", "0"], ["groq:stub-a", "groq:stub-z"]))
        .sleeps,
    ).toEqual([]);
  });

  it("uses no gap when no chain uses groq", async () => {
    expect(
      (await sleepsFor([], ["fixture", "fixture,fixture"])).sleeps,
    ).toEqual([]);
  });

  it("keeps the within-chain throttle rule: the Groq default applies per chain", async () => {
    const dir = tmp();
    const golden = join(dir, "two.jsonl");
    const one = readFileSync(oneCaseGolden(dir), "utf8").trim();
    writeFileSync(golden, `${one}\n${one.replace('"g-1"', '"g-2"')}\n`);
    const log = { models: [] as string[], bodies: [] as string[] };
    const sleeps: number[] = [];
    await run(
      [
        "--compare",
        "groq:stub-a",
        "--compare",
        "fixture",
        "--golden",
        golden,
        "--out",
        dir,
      ],
      { GROQ_API_KEY: FAKE_KEY },
      {
        fetch: perModelStub(log),
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    // First chain: one wait before its second call (just under the 2200 ms default, the stub
    // answers at once), then the gap of 2200 ms; the fixture chain waits for nothing.
    expect(sleeps).toHaveLength(2);
    expect(sleeps[0]).toBeGreaterThan(2000);
    expect(sleeps[0]).toBeLessThanOrEqual(2200);
    expect(sleeps[1]).toBe(2200);
    const md = reportOf(dir).md;
    expect(md).toContain("2200 ms between judge calls on chains that use groq");
  });
});

describe("main --compare, preflight", () => {
  const modelList = (ids: string[]) =>
    new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }), {
      status: 200,
    });

  it("preflights the union of models once, before any chain, and stops on a missing one", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(String(url));
      return modelList(["stub-a"]);
    });
    const dir = tmp();
    const r = await run(
      [
        "--compare",
        "groq:stub-a",
        "--compare",
        "groq:stub-a,groq:stub-gone",
        "--out",
        dir,
        "--throttle-ms",
        "0",
      ],
      { GROQ_API_KEY: FAKE_KEY },
    );
    expect(r.code).toBe(2);
    expect(r.errs.join("\n")).toContain("stub-gone");
    expect(r.errs.join("\n")).not.toContain(FAKE_KEY);
    expect(r.logs).toEqual([]);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("/models");
    expect(readdirSync(dir)).toEqual([]);
  });

  it("lists models once for the whole run when they are all there", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      urls.push(String(url));
      if (String(url).endsWith("/models"))
        return modelList(["stub-a", "stub-z"]);
      const model = (JSON.parse(String(init?.body)) as { model: string }).model;
      return new Response(JSON.stringify(reply(model === "stub-z")), {
        status: 200,
      });
    });
    const dir = tmp();
    const golden = oneCaseGolden(dir);
    const r = await run(
      [
        "--compare",
        "groq:stub-a",
        "--compare",
        "groq:stub-z",
        "--golden",
        golden,
        "--out",
        dir,
        "--throttle-ms",
        "0",
      ],
      { GROQ_API_KEY: FAKE_KEY },
    );
    expect(r.code).toBe(1);
    expect(urls.filter((u) => u.endsWith("/models"))).toHaveLength(1);
    expect(urls[0]).toMatch(/\/models$/);
    expect(urls).toHaveLength(3);
  });
});
