import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildProviders, ChainSpecError, parseChainSpec } from "./chain-spec";
import { main, parseArgs } from "./cli";

// A fake key shape, only used to prove that it never reaches the output.
const FAKE_KEY = "test-key-not-real-0001";

const goodBody = (display: string) => ({
  choices: [
    {
      message: {
        content: JSON.stringify({
          valid: true,
          matchedDisplay: display,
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
  return mkdtempSync(join(base, "eval-test-"));
};

describe("parseChainSpec", () => {
  it("parses fixture and groq with a model, in order", () => {
    expect(parseChainSpec("groq:some-model,fixture")).toEqual([
      { provider: "groq", model: "some-model" },
      { provider: "fixture", model: null },
    ]);
  });

  it("refuses unknown providers, a missing model and a fixture model", () => {
    expect(() => parseChainSpec("openai:x")).toThrow(ChainSpecError);
    expect(() => parseChainSpec("groq")).toThrow(/needs a model/);
    expect(() => parseChainSpec("fixture:x")).toThrow(ChainSpecError);
    expect(() => parseChainSpec(" , ")).toThrow(/empty/);
  });

  it("refuses workersAi loudly instead of skipping it", () => {
    expect(() => parseChainSpec("workersAi:m")).toThrow(/not run/);
  });

  it("needs the key for groq and never echoes one", () => {
    const entries = parseChainSpec("groq:m");
    expect(() => buildProviders(entries, { env: {} })).toThrow(
      /GROQ_API_KEY is not set/,
    );
    try {
      buildProviders(entries, { env: {} });
    } catch (e) {
      expect(String(e)).not.toContain(FAKE_KEY);
    }
    expect(
      buildProviders(entries, { env: { GROQ_API_KEY: FAKE_KEY } })[0]?.name,
    ).toBe("groq");
  });
});

describe("parseArgs", () => {
  it("reads flags and rejects unknown ones", () => {
    expect(
      parseArgs(["--chain", "fixture", "--throttle-ms", "5"]),
    ).toMatchObject({ chain: "fixture", throttleMs: 5 });
    expect(() => parseArgs(["--nope"])).toThrow(ChainSpecError);
    expect(() => parseArgs(["--chain"])).toThrow(/needs a value/);
    expect(() => parseArgs(["--throttle-ms", "x"])).toThrow(ChainSpecError);
  });
});

describe("main", () => {
  const run = async (
    argv: string[],
    env: Record<string, string | undefined> = {},
    fetchImpl?: typeof fetch,
  ) => {
    const logs: string[] = [];
    const errs: string[] = [];
    const code = await main(argv, env, {
      log: (s) => logs.push(s),
      err: (s) => errs.push(s),
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
      now: () => new Date("2026-11-29T10:00:00.000Z"),
    });
    return { code, logs, errs };
  };

  it("runs the fixture chain without a key and writes a report", async () => {
    const out = tmp();
    const { code, logs } = await run(["--chain", "fixture", "--out", out]);
    expect(code).toBe(0);
    expect(logs.join("\n")).toContain("gate passed");
    const files = readdirSync(out);
    expect(files).toEqual(["20261129T1000-fixture.md"]);
    const md = readFileSync(join(out, files[0] ?? ""), "utf8");
    expect(md).toContain("Valid versus invalid accuracy");
    expect(md).toContain("Injection resistance");
    expect(md).toContain("says nothing about any model");
  });

  it("exits 2 with a fixed message for an unknown spec and for a missing key", async () => {
    expect((await run(["--chain", "bogus"])).code).toBe(2);
    const noKey = await run(["--chain", "groq:m", "--out", tmp()]);
    expect(noKey.code).toBe(2);
    expect(noKey.errs.join("\n")).toContain("GROQ_API_KEY is not set");
  });

  it("refuses --golden and --out outside the repository", async () => {
    const a = await run(["--golden", "/etc/passwd"]);
    expect(a.code).toBe(2);
    expect(a.errs.join("\n")).toContain(
      "--golden must be inside the repository",
    );
    const b = await run(["--out", "../../../../../outside"]);
    expect(b.code).toBe(2);
    expect(b.errs.join("\n")).toContain("--out must be inside the repository");
  });

  it("explains each fixture disagreement in the report", async () => {
    const out = tmp();
    await run(["--chain", "fixture", "--out", out]);
    const md = readFileSync(join(out, readdirSync(out)[0] ?? ""), "utf8");
    for (const id of ["g-0039", "g-0054", "g-0058"]) {
      expect(md).toMatch(new RegExp(`\\| ${id} \\|.*\\| (Scripted)`));
    }
    expect(md).not.toMatch(/FAIL|FAILED/);
  });

  it("exits 2 for a malformed golden file, naming the line", async () => {
    const dir = tmp();
    const bad = join(dir, "bad.jsonl");
    writeFileSync(bad, "{oops\n");
    const r = await run(["--golden", bad, "--out", dir]);
    expect(r.code).toBe(2);
    expect(r.errs.join("\n")).toContain("bad.jsonl:1");
  });

  it("drives the groq wiring with a stub fetch, retries a 429 once, and never prints the key", async () => {
    const dir = tmp();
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
        answer: "the thing, version two",
        expected: {
          status: "scored",
          tier: "slop",
          valid: true,
          matchedDisplay: "Thing",
        },
        tags: ["partial"],
      })}\n`,
    );
    let calls = 0;
    const seenAuth: string[] = [];
    const stub: typeof fetch = async (_url, init) => {
      calls += 1;
      seenAuth.push(
        String((init?.headers as Record<string, string>)?.authorization),
      );
      if (calls === 1)
        return new Response("{}", {
          status: 429,
          headers: { "retry-after": "0" },
        });
      return new Response(JSON.stringify(goodBody("Thing")), { status: 200 });
    };
    const r = await run(
      [
        "--chain",
        "groq:stub-model",
        "--golden",
        golden,
        "--out",
        dir,
        "--throttle-ms",
        "0",
      ],
      { GROQ_API_KEY: FAKE_KEY },
      stub,
    );
    expect(calls).toBe(2);
    expect(seenAuth[0]).toBe(`Bearer ${FAKE_KEY}`);
    expect(r.code).toBe(0);
    const all = [...r.logs, ...r.errs].join("\n");
    expect(all).not.toContain(FAKE_KEY);
    const md = readFileSync(
      join(dir, readdirSync(dir).find((f) => f.endsWith(".md")) ?? ""),
      "utf8",
    );
    expect(md).not.toContain(FAKE_KEY);
    expect(md).toContain("cases retried after a rate limit: 1");
    expect(md).toContain(
      "Tokens (as reported by the provider): 100 in, 10 out.",
    );
  });
});
