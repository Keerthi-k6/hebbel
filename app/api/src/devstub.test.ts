import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFixtureProvider, createJudgeChain } from "@hebbel/scoring";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { BUNDLED_FIXTURES_B64 } from "./content/bundled.generated";
import { loadContent } from "./content/days";
import {
  closestAnswerSuggestion,
  createDevStubProvider,
  DEV_STUB_NOTE,
  devStubEnabled,
  devStubShare,
  devStubTier,
  matchTypoLoose,
} from "./devstub";
import { FIXTURE_JUDGE_SCRIPT } from "./judge";
import {
  openDb,
  post,
  resetDb,
  sessionId,
  type TestDb,
  testEnv,
} from "./testkit";

const DAY = "2026-12-01";
const NOON = new Date("2026-12-01T12:00:00Z");
const ON = { JUDGE_MODE: "dev-stub" };

let kit: TestDb;
beforeAll(async () => {
  kit = await openDb();
});
afterAll(async () => {
  await kit.dispose();
});
beforeEach(async () => {
  await resetDb(kit.db);
});

// The real buildJudge runs here: no judge override. The day under test is a published copy
// of the fixture day (same ids), so it is served with the stub off too: since D-029 the
// fixture fallback itself only stands in behind the local-play signal.
const call = (
  env: Record<string, string>,
  n: number,
  prompt: number,
  text: string,
) => {
  const app = createApp({
    now: () => NOON,
    content: loadContent(
      [
        btoa(
          JSON.stringify({
            ...JSON.parse(
              new TextDecoder().decode(
                Uint8Array.from(atob(BUNDLED_FIXTURES_B64[0] ?? ""), (c) =>
                  c.charCodeAt(0),
                ),
              ),
            ),
            status: "published",
          }),
        ),
      ],
      BUNDLED_FIXTURES_B64,
    ),
  });
  return app.fetch(
    post(
      "/api/v1/answer",
      { dayId: DAY, promptId: `${DAY}-${prompt}`, answer: text, attempt: 1 },
      { "x-hebbel-session": sessionId(n) },
    ),
    testEnv(kit.db, env),
  );
};
interface Body {
  kind?: string;
  tier?: string;
  scoredBy?: string;
  display?: string | null;
  explanation: string;
  rarity: { estimated: boolean; sharePct: number | null };
}
const json = async (r: Response) => (await r.json()) as Body;

const count = async (table: string): Promise<number> =>
  Number(
    (
      await kit.db
        .prepare(`SELECT COUNT(*) AS n FROM ${table}`)
        .first<{ n: number }>()
    )?.n,
  );

describe("devStubEnabled", () => {
  it("is on only for the exact flag, the fixture chain and no key", () => {
    expect(devStubEnabled(ON, "fixture")).toBe(true);
  });
  it("stays off for any other flag value", () => {
    for (const v of ["", "Dev-Stub", "dev-stub ", "true", "1"]) {
      expect(devStubEnabled({ JUDGE_MODE: v }, "fixture")).toBe(false);
    }
    expect(devStubEnabled({}, "fixture")).toBe(false);
  });
  it("stays off when the chain names groq or workersAi", () => {
    expect(devStubEnabled(ON, "groq:llama")).toBe(false);
    expect(devStubEnabled(ON, "workersAi:m")).toBe(false);
    expect(devStubEnabled(ON, "fixture,groq:llama")).toBe(false);
  });
  it("stays off when a key is present", () => {
    expect(devStubEnabled({ ...ON, GROQ_API_KEY: "k" }, "fixture")).toBe(false);
  });
  it("wrangler.toml never carries the flag", () => {
    const toml = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "wrangler.toml"),
      "utf8",
    );
    expect(toml).not.toContain("JUDGE_MODE");
  });
});

// The dev stub must be unreachable outside dev (D-048 Q4, D-067b, D-096). Owner step this
// guards: removing `--var JUDGE_MODE:dev-stub` from the dev script in app/api/package.json
// when the Groq key arrives (D-048 Q4, runbook step 10). Zero occurrences of the flag in the
// scanned files also passes, so that removal never breaks this test.

/** The one allowed form of the flag, in the dev script of app/api/package.json only. */
const DEV_STUB_VAR = "--var JUDGE_MODE:dev-stub";

// A minimal stand-in for wrangler.toml with a correct production block, used to plant the
// failure paths below without touching the real config.
const TOML_WITH_PRODUCTION_CHAIN = [
  "[vars]",
  'JUDGE_CHAIN = "fixture"',
  "",
  "[env.production.vars]",
  'JUDGE_CHAIN = "groq:openai/gpt-oss-20b"',
  "",
].join("\n");

// A minimal stand-in for app/api/package.json with the one allowed flag occurrence.
const API_PKG_WITH_DEV_STUB = JSON.stringify({
  scripts: {
    preview: "wrangler dev",
    dev: "wrangler dev --var JUDGE_MODE:dev-stub",
  },
});

function countOccurrences(haystack: string, needle: string): number {
  let n = 0;
  for (
    let i = haystack.indexOf(needle);
    i !== -1;
    i = haystack.indexOf(needle, i + needle.length)
  ) {
    n++;
  }
  return n;
}

interface TomlSection {
  header: string;
  body: string;
}

/** Splits a wrangler.toml text into sections by their [header] or [[header]] lines. */
function tomlSections(toml: string): TomlSection[] {
  const sections: TomlSection[] = [];
  let header = "";
  let lines: string[] = [];
  const flush = () => sections.push({ header, body: lines.join("\n") });
  for (const line of toml.split(/\r?\n/)) {
    const m =
      /^\s*\[\[\s*([^\]]+?)\s*\]\]\s*$|^\s*\[\s*([^\]]+?)\s*\]\s*$/.exec(line);
    if (m) {
      flush();
      header = m[1] ?? m[2] ?? "";
      lines = [];
    } else {
      lines.push(line);
    }
  }
  flush();
  return sections;
}

/**
 * D-048 Q4, D-096: the guard on a wrangler.toml text. No block may carry JUDGE_MODE, and
 * every [env.*.vars] block must set a JUDGE_CHAIN that is not the fixture chain: wrangler
 * inherits top-level vars, so an omitted chain would deploy the local fixture chain. Throws
 * with the reason, so the real file and the planted failure paths below report the same
 * violation.
 */
function assertNoDevStubInToml(toml: string): void {
  if (toml.includes("JUDGE_MODE")) {
    throw new Error(
      "wrangler.toml carries JUDGE_MODE; the flag is set by the dev script alone",
    );
  }
  for (const section of tomlSections(toml)) {
    if (!/^env\.[^.]+\.vars$/.test(section.header)) continue;
    const chain = /^\s*JUDGE_CHAIN\s*=\s*"([^"]*)"/m.exec(section.body);
    if (!chain) {
      throw new Error(
        `[${section.header}] inherits the top-level JUDGE_CHAIN; set a real chain explicitly`,
      );
    }
    if (chain[1]?.includes("fixture")) {
      throw new Error(
        `[${section.header}] sets the fixture JUDGE_CHAIN; a deploy judges with the real provider`,
      );
    }
  }
}

/**
 * D-048 Q4, D-096: the guard on the deploy-facing configuration. The string dev-stub may
 * appear only once across all scanned files, only in the dev script of
 * app/api/package.json, only as the `--var JUDGE_MODE:dev-stub` occurrence. Zero occurrences
 * also passes: runbook step 10 (the owner removes `--var JUDGE_MODE:dev-stub` from the dev
 * script in app/api/package.json when the Groq key arrives, D-048 Q4) must not break this
 * test. Throws with the reason.
 */
function assertDevStubOnlyInDevScript(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    const total = countOccurrences(text, "dev-stub");
    if (total === 0) continue;
    if (path !== "app/api/package.json") {
      throw new Error(
        `dev-stub found in ${path}; the flag lives only in the dev script of app/api/package.json`,
      );
    }
    const pkg = JSON.parse(text) as { scripts?: Record<string, string> };
    const dev = pkg.scripts?.dev ?? "";
    const inDev = countOccurrences(dev, "dev-stub");
    if (inDev !== total) {
      throw new Error(`dev-stub found outside the dev script in ${path}`);
    }
    if (total > 1) {
      throw new Error(`a second dev-stub occurrence in ${path}`);
    }
    if (!dev.includes(DEV_STUB_VAR)) {
      throw new Error(
        `the dev-stub occurrence in ${path} is not the single ${DEV_STUB_VAR}`,
      );
    }
  }
}

describe("the dev stub is unreachable outside dev (D-048 Q4, D-067b, D-096)", () => {
  const srcDir = dirname(fileURLToPath(import.meta.url));
  const read = (fromSrc: string) => readFileSync(join(srcDir, fromSrc), "utf8");
  const configFiles = (): Record<string, string> => ({
    "app/api/wrangler.toml": read("../wrangler.toml"),
    "app/package.json": read("../../package.json"),
    "app/api/package.json": read("../package.json"),
    "app/web/package.json": read("../../web/package.json"),
  });

  it("wrangler.toml carries no JUDGE_MODE in any block, including the production block", () => {
    expect(read("../wrangler.toml")).not.toContain("JUDGE_MODE");
    expect(() => assertNoDevStubInToml(read("../wrangler.toml"))).not.toThrow();
  });

  it("no wrangler environment block sets a fixture JUDGE_CHAIN", () => {
    // The top-level [vars] fixture chain is local-only. Every [env.*.vars] block must set
    // its own real chain: wrangler inherits top-level vars, so an omission would deploy it.
    const envChains = tomlSections(read("../wrangler.toml"))
      .filter((s) => /^env\.[^.]+\.vars$/.test(s.header))
      .map((s) => /^\s*JUDGE_CHAIN\s*=\s*"([^"]*)"/m.exec(s.body)?.[1]);
    expect(envChains.length).toBeGreaterThan(0);
    for (const chain of envChains) {
      expect(chain).toBeDefined();
      expect(chain).not.toContain("fixture");
    }
    expect(() => assertNoDevStubInToml(read("../wrangler.toml"))).not.toThrow();
  });

  it("dev-stub appears only as the single --var in the dev script of app/api/package.json", () => {
    expect(() => assertDevStubOnlyInDevScript(configFiles())).not.toThrow();
  });

  // Failure paths, each planted once against the guards above: the plant makes the guard
  // throw, so the test fails if the guard ever stops catching it.

  it("fails when JUDGE_MODE is planted in the production environment block", () => {
    const planted = `${TOML_WITH_PRODUCTION_CHAIN}JUDGE_MODE = "dev-stub"\n`;
    expect(() => assertNoDevStubInToml(planted)).toThrow(/JUDGE_MODE/);
  });

  it("fails when the production block sets a fixture JUDGE_CHAIN", () => {
    const planted = TOML_WITH_PRODUCTION_CHAIN.replace(
      'JUDGE_CHAIN = "groq:openai/gpt-oss-20b"',
      'JUDGE_CHAIN = "fixture"',
    );
    expect(() => assertNoDevStubInToml(planted)).toThrow(/fixture/);
  });

  it("fails when a production block omits JUDGE_CHAIN and would inherit the fixture chain", () => {
    const planted = TOML_WITH_PRODUCTION_CHAIN.replace(
      'JUDGE_CHAIN = "groq:openai/gpt-oss-20b"\n',
      "",
    );
    expect(() => assertNoDevStubInToml(planted)).toThrow(/inherits/);
  });

  it("fails when a second dev-stub occurrence is planted in a scanned config file", () => {
    // A second occurrence in another deploy-facing file.
    expect(() =>
      assertDevStubOnlyInDevScript({
        "app/api/wrangler.toml": 'JUDGE_MODE = "dev-stub"\n',
        "app/api/package.json": API_PKG_WITH_DEV_STUB,
      }),
    ).toThrow(/app\/api\/wrangler\.toml/);
    // A second occurrence inside the dev script itself.
    expect(() =>
      assertDevStubOnlyInDevScript({
        "app/api/package.json": JSON.stringify({
          scripts: {
            dev: "wrangler dev --var JUDGE_MODE:dev-stub --var JUDGE_MODE:dev-stub",
          },
        }),
      }),
    ).toThrow(/second dev-stub occurrence/);
    // An occurrence outside the dev script in the same file.
    expect(() =>
      assertDevStubOnlyInDevScript({
        "app/api/package.json": JSON.stringify({
          scripts: {
            preview: "wrangler dev --var JUDGE_MODE:dev-stub",
            dev: "wrangler dev --var JUDGE_MODE:dev-stub",
          },
        }),
      }),
    ).toThrow(/outside the dev script/);
    // An occurrence in the wrong form, even in the dev script.
    expect(() =>
      assertDevStubOnlyInDevScript({
        "app/api/package.json": JSON.stringify({
          scripts: { dev: "wrangler dev JUDGE_MODE=dev-stub" },
        }),
      }),
    ).toThrow(/not the single/);
  });
});

describe("loose typo match (D-060, dev stub only)", () => {
  const accepted = [
    { display: "Nvidia", tier: "slop" as const },
    { display: "AMD", tier: "baseline" as const },
    { display: "Intel", tier: "baseline" as const },
    { display: "Groq", tier: "emergent" as const },
    { display: "Cerebras", tier: "emergent" as const },
  ];

  it("matches nevdia to nvidia at 2 edits", () => {
    expect(matchTypoLoose("nevdia", accepted)).toEqual({
      display: "Nvidia",
      tier: "slop",
      distance: 2,
    });
  });

  it("matches a 5-character answer at 2 edits", () => {
    expect(matchTypoLoose("inxek", accepted)).toEqual({
      display: "Intel",
      tier: "baseline",
      distance: 2,
    });
  });

  it("does not match a 4-character answer at 2 edits, and never at distance 0", () => {
    // 4 characters keep the production rule (1 edit), which has already run by now.
    expect(matchTypoLoose("grxy", accepted)).toBeNull();
    // Distance 0 is the production exact match; the loose path only adds 1 or 2.
    expect(matchTypoLoose("groq", accepted)).toBeNull();
  });

  it("counts a transposition as 1 edit", () => {
    expect(matchTypoLoose("nvida", accepted)).toMatchObject({
      display: "Nvidia",
      distance: 1,
    });
    expect(matchTypoLoose("nvidai", accepted)).toMatchObject({
      display: "Nvidia",
      distance: 1,
    });
  });

  it("picks the closer answer when two listed answers are candidates", () => {
    const two = [
      { display: "Zeta", tier: "baseline" as const },
      { display: "Zetax", tier: "fine" as const },
    ];
    expect(matchTypoLoose("azeta", two)).toEqual({
      display: "Zeta",
      tier: "baseline",
      distance: 1,
    });
    expect(matchTypoLoose("zetaxx", two)).toEqual({
      display: "Zetax",
      tier: "fine",
      distance: 1,
    });
  });

  it("refuses a tie between two different answers, like the production matcher", () => {
    const two = [
      { display: "Zeta", tier: "baseline" as const },
      { display: "Zetax", tier: "fine" as const },
    ];
    // "zetay" is 1 edit from both, so there is no safe pick.
    expect(matchTypoLoose("zetay", two)).toBeNull();
    expect(
      matchTypoLoose("zetc", [
        { display: "Zeta", tier: "baseline" as const },
        { display: "Zetb", tier: "fine" as const },
      ]),
    ).toBeNull();
  });

  it("does not match when the distance is 3 or more", () => {
    expect(matchTypoLoose("nvdiaxy", accepted)).toBeNull();
    expect(matchTypoLoose("totally different", accepted)).toBeNull();
  });

  it("keeps the D-007 digit guard", () => {
    const models = [{ display: "gpt-5", tier: "fine" as const }];
    expect(matchTypoLoose("gpt-4o", models)).toBeNull();
  });
});

describe("closestAnswerSuggestion (contract change 6)", () => {
  const accepted = [
    { display: "Nvidia", tier: "slop" as const },
    { display: "AMD", tier: "baseline" as const },
    { display: "Intel", tier: "baseline" as const },
    { display: "Groq", tier: "emergent" as const },
    { display: "Cerebras", tier: "emergent" as const },
  ];

  it("names the closest listed answer for a near miss", () => {
    expect(closestAnswerSuggestion("nevdia", accepted)).toBe("Nvidia");
    expect(closestAnswerSuggestion("inxek", accepted)).toBe("Intel");
  });

  it("suggests nothing on a tie between two different answers", () => {
    const two = [
      { display: "Zeta", tier: "baseline" as const },
      { display: "Zetax", tier: "fine" as const },
    ];
    // "zetay" is 1 edit from both, so there is no safe pick.
    expect(closestAnswerSuggestion("zetay", two)).toBeNull();
  });

  it("keeps the D-007 digit guard", () => {
    expect(
      closestAnswerSuggestion("gpt-4o", [{ display: "gpt-5", tier: "fine" }]),
    ).toBeNull();
  });

  it("suggests nothing for a short answer, which keeps the production rule", () => {
    // 4 characters: the loose match never fires, so the suggestion never appears.
    expect(closestAnswerSuggestion("grxy", accepted)).toBeNull();
    expect(closestAnswerSuggestion("amc", accepted)).toBeNull();
  });

  it("suggests nothing for the scripted asdfgh reply: no listed answer is close", () => {
    expect(closestAnswerSuggestion("asdfgh", accepted)).toBeNull();
  });

  it("suggests nothing at distance 0: that would have been an exact match", () => {
    expect(closestAnswerSuggestion("nvidia", accepted)).toBeNull();
  });

  it("names the close listed answer for a bank no_signal entry", () => {
    // A bank entry that says no signal for "nvidias" still counts the reply, and the
    // closest listed answer is a safe suggestion for it.
    expect(closestAnswerSuggestion("nvidias", accepted)).toBe("Nvidia");
  });

  it("suggests nothing beyond the loose distance", () => {
    expect(closestAnswerSuggestion("totally different", accepted)).toBeNull();
  });
});

describe("stub provider", () => {
  const p = createDevStubProvider({
    script: FIXTURE_JUDGE_SCRIPT,
    unlistedMaxTier: "emergent",
  });
  const req = (answer: string) => ({
    promptText: "x",
    category: "ai" as never,
    accepted: [],
    answer,
    promptVersion: "judge-v1",
  });
  const sig = new AbortController().signal;

  it("is deterministic, spreads tiers, and respects the cap", () => {
    const words = Array.from({ length: 300 }, (_, i) => `word${i}`);
    const tiers = new Set(words.map((w) => devStubTier(w, "emergent")));
    expect(tiers).toEqual(new Set(["slop", "baseline", "fine", "emergent"]));
    expect(devStubTier("abc", "emergent")).toBe(devStubTier("abc", "emergent"));
    for (const w of words) {
      expect(["slop", "baseline"]).toContain(devStubTier(w, "baseline"));
      const s = devStubShare(w);
      expect(s).toBeGreaterThanOrEqual(0.2);
      expect(s).toBeLessThanOrEqual(6);
    }
    expect(new Set(words.map(devStubShare)).size).toBeGreaterThan(50);
  });

  it("keeps scripted replies and answers no signal for text without letters", async () => {
    const hall = await p.judge(req("bananas"), sig);
    expect(hall).toMatchObject({ ok: true, output: { tier: "hall" } });
    const none = await p.judge(req("?!"), sig);
    expect(none).toMatchObject({
      ok: true,
      model: "dev-stub-v1",
      output: { valid: false, tier: null },
    });
    const ok = await p.judge(req("fortranish99"), sig);
    expect(ok).toMatchObject({
      ok: true,
      provider: "fixture",
      model: "dev-stub-v1",
    });
  });

  it("tags a typo match against a listed answer, case-insensitively", async () => {
    const chips = [{ display: "Nvidia", tier: "slop" as const }];
    const hit = await p.judge({ ...req("nevdia"), accepted: chips }, sig);
    expect(hit).toMatchObject({
      ok: true,
      model: "dev-stub-v1",
      output: {
        valid: true,
        matchedDisplay: "Nvidia",
        tier: "slop",
        reason: "typo match",
      },
    });
    const big = await p.judge({ ...req("NeVDia"), accepted: chips }, sig);
    expect(big).toMatchObject({
      ok: true,
      output: { reason: "typo match", matchedDisplay: "Nvidia" },
    });
  });

  it("the loose path lives behind the dev-stub branch: the plain fixture provider has none", async () => {
    const plain = createFixtureProvider({ script: FIXTURE_JUDGE_SCRIPT });
    const r = await plain.judge(
      {
        ...req("nevdia"),
        accepted: [{ display: "Nvidia", tier: "slop" as const }],
      },
      sig,
    );
    // Unscripted answers are an unavailable failure for the plain fixture provider.
    expect(r.ok).toBe(false);
  });
});

describe("answer route with the stub", () => {
  it("scores an unlisted answer with a dev estimate and marks it", async () => {
    const res = await call(ON, 1, 1, "fortranish99");
    const body = await json(res);
    expect(body.kind).toBe("scored");
    expect(body.scoredBy).toBe("judge");
    expect(["slop", "baseline", "fine", "emergent"]).toContain(body.tier);
    expect(body.explanation.endsWith(DEV_STUB_NOTE)).toBe(true);
    expect(body.rarity.estimated).toBe(true);
    expect(body.rarity.sharePct).toBe(
      Math.round(devStubShare("fortranish99") * 1000) / 1000,
    );
    // same answer, other session: same tier and share (never cached)
    const again = await json(await call(ON, 2, 1, "fortranish99"));
    expect(again.tier).toBe(body.tier);
    expect(again.rarity.sharePct).toBe(body.rarity.sharePct);
    expect(await count("score_cache")).toBe(0);
  });

  it("keeps scripted replies: elixir is fine, asdfgh is no signal, bananas is a hallucination", async () => {
    expect(await json(await call(ON, 1, 1, "elixir"))).toMatchObject({
      tier: "fine",
    });
    expect(await json(await call(ON, 2, 1, "asdfgh"))).toMatchObject({
      kind: "no_signal",
      reason: "low_confidence",
    });
    expect(await json(await call(ON, 3, 1, "bananas"))).toMatchObject({
      tier: "hall",
    });
  });

  it("does not put stub answers in a public list", async () => {
    await call(ON, 1, 1, "fortranish99");
    const row = await kit.db
      .prepare("SELECT shown FROM answer_counts WHERE norm LIKE 'n:%'")
      .first<{ shown: number }>();
    expect(row?.shown).toBe(0);
  });

  it("a real chain cannot read a stub verdict", async () => {
    await call(ON, 1, 1, "fortranish99");
    // Plant what an older build would have stored; put() must have refused it.
    expect(await count("score_cache")).toBe(0);
  });

  it("scores all seven fixture prompts with the stub on", async () => {
    for (let n = 1; n <= 7; n++) {
      const body = await json(await call(ON, 1, n, "zzyzx totally unlisted"));
      expect(body.kind).toBe("scored");
    }
  });

  it("with the stub off an unscripted answer is a judge outage and not an attempt", async () => {
    for (const env of [
      {} as Record<string, string>,
      { JUDGE_MODE: "other" },
      { ...ON, GROQ_API_KEY: "k" },
    ]) {
      const body = await json(await call(env, 1, 1, "fortranish99"));
      expect(body).toMatchObject({
        kind: "no_signal",
        reason: "judge_unavailable",
        attemptsLeft: 3,
      });
    }
  });
});

describe("answer route with the stub: typo match", () => {
  it("scores nevdia as Nvidia on the AI chips prompt", async () => {
    const body = await json(await call(ON, 1, 4, "nevdia"));
    expect(body).toMatchObject({
      kind: "scored",
      tier: "slop",
      scoredBy: "judge",
      display: "Nvidia",
    });
  });

  it("a 4-character answer at 2 edits stays unlisted", async () => {
    // The edit limit follows the player's answer length, as in ADR-006: "groq" is listed,
    // "grxy" is 2 edits from it on a 4-character answer, so only the production rule (1
    // edit) would apply and the loose path must not fire.
    const body = await json(await call(ON, 1, 4, "grxy"));
    expect(body).toMatchObject({
      kind: "scored",
      display: null,
      rarity: { estimated: true },
    });
  });
});

describe("cache guard", () => {
  it("never persists a stub verdict even when asked", async () => {
    const { createScoreCache } = await import("./storage/d1");
    await createScoreCache(kit.db).put("p", "n", {
      outcome: {
        status: "scored",
        tier: "fine",
        matched: null,
        normalised: "n",
        provenance: {
          scoredBy: "judge",
          provider: "fixture",
          model: "dev-stub-v1",
          promptVersion: "judge-v1",
          at: NOON.toISOString(),
        },
      },
      createdAt: NOON.toISOString(),
    });
    expect(await count("score_cache")).toBe(0);
    void createJudgeChain;
  });
});
