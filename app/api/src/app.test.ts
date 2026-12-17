import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Day, DaySchema, TIERS } from "@hebbel/contracts";
import { createFixtureProvider, createJudgeChain } from "@hebbel/scoring";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createApp } from "./app";
import { BUNDLED_FIXTURES_B64 } from "./content/bundled.generated";
import { type ContentSet, loadContent } from "./content/days";
import type { ApiEnv } from "./env";
import { FIXTURE_JUDGE_SCRIPT } from "./judge";
import {
  BASE_ENV,
  openDb,
  post,
  resetDb,
  sessionId,
  type TestDb,
  testEnv,
} from "./testkit";

const fixtureDay = (): Day =>
  DaySchema.parse(
    JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(BUNDLED_FIXTURES_B64[0] ?? ""), (c) =>
          c.charCodeAt(0),
        ),
      ),
    ),
  );

const asB64 = (d: Day): string => btoa(JSON.stringify(d));

/** A published copy of the fixture day under another date. */
function publishedDay(dayId: string, number: number): Day {
  const d = fixtureDay();
  return {
    ...d,
    dayId,
    number,
    status: "published",
    contentVersion: `v-${dayId}`,
    prompts: d.prompts.map((p) => ({
      ...p,
      dayId,
      id: `${dayId}-${p.position}`,
    })),
  };
}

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

const FIXTURE_DAY = "2026-12-01";
const P = (n: number) => `${FIXTURE_DAY}-${n}`;
const NOON = new Date("2026-12-01T12:00:00Z");

interface Harness {
  call: (req: Request) => Promise<Response>;
  providerCalls: () => number;
  setNow: (d: Date) => void;
  /** Forces the judge provider to fail (an outage) while true. */
  setJudgeDown: (down: boolean) => void;
}

/** The local-play env (D-047): the fixture day stands in only behind this signal (D-029). */
const LOCAL_PLAY = { JUDGE_MODE: "dev-stub" };

function harness(
  // Defaults to the local-play shape because most tests play the fixture day. Pass a full
  // env object to override it; production shape is harness({}) with no JUDGE_MODE.
  env: Record<string, string> = LOCAL_PLAY,
  content?: ContentSet,
  script: Record<string, unknown> = FIXTURE_JUDGE_SCRIPT,
): Harness {
  let now = NOON;
  let down = false;
  const fixture = createFixtureProvider({
    script: script as never,
  });
  // Test-local wrapper: while `down`, the provider throws and the chain reports an outage.
  const provider = {
    ...fixture,
    judge: (...args: Parameters<typeof fixture.judge>) => {
      if (down) {
        fixture.calls.push(args[0]);
        throw new Error("forced outage");
      }
      return fixture.judge(...args);
    },
  };
  const app = createApp({
    now: () => now,
    content: content ?? loadContent([], BUNDLED_FIXTURES_B64),
    judge: () => ({
      chain: createJudgeChain({ providers: [provider] }),
      providers: [{ provider: "fixture", healthy: true }],
    }),
  });
  const e = testEnv(kit.db, env);
  return {
    call: (req) => Promise.resolve(app.fetch(req, e)),
    providerCalls: () => fixture.calls.length,
    setNow: (d) => {
      now = d;
    },
    setJudgeDown: (d) => {
      down = d;
    },
  };
}

const answer = (
  h: Harness,
  n: number,
  text: string,
  prompt = 1,
  extra: Record<string, unknown> = {},
) =>
  h.call(
    post(
      "/api/v1/answer",
      {
        dayId: FIXTURE_DAY,
        promptId: P(prompt),
        answer: text,
        attempt: 1,
        ...extra,
      },
      { "x-hebbel-session": sessionId(n) },
    ),
  );

const json = async (r: Response) => (await r.json()) as Record<string, unknown>;

/** Builds a string from code points: escapes of invisible characters do not survive formatting. */
const cp = (...codes: number[]): string => String.fromCodePoint(...codes);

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

const count = async (table: string): Promise<number> =>
  Number(
    (
      await kit.db
        .prepare(`SELECT COUNT(*) AS n FROM ${table}`)
        .first<{ n: number }>()
    )?.n,
  );

describe("GET day", () => {
  it("returns the public view only: no answer, alias or tier leaves the Worker", async () => {
    const h = harness();
    const res = await h.call(new Request("http://local/api/v1/day/today"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("public");
    const body = await json(res);
    expect(Object.keys(body).sort()).toEqual(
      ["contentVersion", "dayId", "number", "prompts", "timerSeconds"].sort(),
    );
    const day = fixtureDay();
    const secrets = new Set<string>();
    for (const p of day.prompts) {
      for (const a of p.answers) {
        secrets.add(a.display.toLowerCase());
        for (const al of a.aliases) secrets.add(al.toLowerCase());
        secrets.add(a.id);
        secrets.add(a.sources[0]?.url ?? "");
      }
    }
    for (const t of Object.keys(TIERS)) secrets.add(t);
    const strings: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "string") strings.push(v.toLowerCase());
      else if (Array.isArray(v)) for (const x of v) walk(x);
      else if (v && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) {
          strings.push(k.toLowerCase());
          walk(x);
        }
      }
    };
    walk(body);
    for (const s of strings) expect(secrets.has(s), s).toBe(false);
    const text = JSON.stringify(body).toLowerCase();
    for (const key of ["answers", "aliases", "tier", "estshare", "sources"]) {
      expect(text).not.toContain(`"${key}"`);
    }
  });

  it("serves a day by id, and returns the right errors for the others", async () => {
    const h = harness();
    expect(
      (await h.call(new Request(`http://local/api/v1/day/${FIXTURE_DAY}`)))
        .status,
    ).toBe(200);
    const unknown = await h.call(
      new Request("http://local/api/v1/day/2020-01-01"),
    );
    expect(unknown.status).toBe(404);
    expect(((await json(unknown)).error as { code: string }).code).toBe(
      "not_found",
    );
    const bad = await h.call(new Request("http://local/api/v1/day/nope"));
    expect(bad.status).toBe(400);
  });

  it("keeps yesterday open only inside the grace window", async () => {
    const content = loadContent([
      asB64(publishedDay("2026-12-01", 1)),
      asB64(publishedDay("2026-12-02", 2)),
    ]);
    const h = harness({}, content);
    const get = () => h.call(new Request("http://local/api/v1/day/2026-12-01"));
    h.setNow(new Date("2026-12-02T00:05:00Z"));
    expect((await get()).status).toBe(200);
    h.setNow(new Date("2026-12-02T00:11:00Z"));
    const closed = await get();
    expect(closed.status).toBe(404);
    expect(((await json(closed)).error as { code: string }).code).toBe(
      "day_not_open",
    );
    const today = await h.call(new Request("http://local/api/v1/day/today"));
    expect((await json(today)).dayId).toBe("2026-12-02");
  });
});

describe("fixture day is local-play only (D-029)", () => {
  /** The fixture answers that must never surface in a production response. */
  const fixtureSecrets = (): Set<string> => {
    const secrets = new Set<string>();
    for (const p of fixtureDay().prompts) {
      for (const a of p.answers) {
        secrets.add(a.display.toLowerCase());
        for (const al of a.aliases) secrets.add(al.toLowerCase());
      }
    }
    return secrets;
  };

  /** No response string may be a fixture answer, and the fixture day id may not appear. */
  const expectNoFixture = (body: unknown): void => {
    const secrets = fixtureSecrets();
    const strings: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "string") strings.push(v.toLowerCase());
      else if (Array.isArray(v)) for (const x of v) walk(x);
      else if (v && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) {
          strings.push(k.toLowerCase());
          walk(x);
        }
      }
    };
    walk(body);
    for (const s of strings) expect(secrets.has(s), s).toBe(false);
    expect(JSON.stringify(body)).not.toContain(FIXTURE_DAY);
  };

  it("production shape: a missing day yields the empty-day path, never the fixture day", async () => {
    // No JUDGE_MODE: the Worker as deployed. No published day is bundled yet.
    const h = harness({}, loadContent([], BUNDLED_FIXTURES_B64));
    const today = await h.call(new Request("http://local/api/v1/day/today"));
    expect(today.status).toBe(404);
    const todayBody = await json(today);
    expect((todayBody.error as { code: string }).code).toBe("not_found");
    expectNoFixture(todayBody);
    // The fixture day is not reachable by id either: not_found, not the fixture content.
    const byId = await h.call(
      new Request(`http://local/api/v1/day/${FIXTURE_DAY}`),
    );
    expect(byId.status).toBe(404);
    expectNoFixture(await json(byId));
    // And a fixture prompt cannot be answered: the day simply does not exist.
    const ans = await h.call(
      post(
        "/api/v1/answer",
        { dayId: FIXTURE_DAY, promptId: P(1), answer: "python", attempt: 1 },
        { "x-hebbel-session": sessionId(1) },
      ),
    );
    expect(ans.status).toBe(404);
    expectNoFixture(await json(ans));
    // Health reports the empty-day path, not the fixture content version.
    const health = await json(
      await h.call(new Request("http://local/api/v1/health")),
    );
    expect(health).toMatchObject({ ok: false, contentVersion: "none" });
    expectNoFixture(health);
  });

  it("local play: with the dev stub on and no published days, the fixture day still stands in", async () => {
    const h = harness(
      { JUDGE_MODE: "dev-stub" },
      loadContent([], BUNDLED_FIXTURES_B64),
    );
    const today = await h.call(new Request("http://local/api/v1/day/today"));
    expect(today.status).toBe(200);
    expect((await json(today)).dayId).toBe(FIXTURE_DAY);
    expect(
      (await h.call(new Request(`http://local/api/v1/day/${FIXTURE_DAY}`)))
        .status,
    ).toBe(200);
  });

  it("a published day for today is served in both modes", async () => {
    const content = loadContent(
      [asB64(publishedDay(FIXTURE_DAY, 1))],
      BUNDLED_FIXTURES_B64,
    );
    const modes: Record<string, string>[] = [{}, { JUDGE_MODE: "dev-stub" }];
    for (const env of modes) {
      const h = harness(env, content);
      const today = await json(
        await h.call(new Request("http://local/api/v1/day/today")),
      );
      expect(today.dayId).toBe(FIXTURE_DAY);
      expect(today.contentVersion).toBe(`v-${FIXTURE_DAY}`);
    }
  });
});

describe("the ALLOW_FIXTURE_DAY dev-only flag (D-100 item 3, D-099b)", () => {
  it("keyed local play: with a Groq key the stub signal is off, the flag keeps the fixture day standing in", async () => {
    // The dev script always sets JUDGE_MODE=dev-stub and ALLOW_FIXTURE_DAY=1; a key in the
    // gitignored dev vars turns devStubEnabled off (D-047/D-060), and before this flag that
    // left nothing to play (D-099b). The flag alone reopens the fixture stand-in.
    const h = harness(
      { JUDGE_MODE: "dev-stub", GROQ_API_KEY: "k", ALLOW_FIXTURE_DAY: "1" },
      loadContent([], BUNDLED_FIXTURES_B64),
    );
    const today = await h.call(new Request("http://local/api/v1/day/today"));
    expect(today.status).toBe(200);
    expect((await json(today)).dayId).toBe(FIXTURE_DAY);
    expect(
      (await h.call(new Request(`http://local/api/v1/day/${FIXTURE_DAY}`)))
        .status,
    ).toBe(200);
    // And the day is playable end to end.
    const scored = await json(await answer(h, 1, "Python"));
    expect(scored).toMatchObject({ kind: "scored", display: "Python" });
  });

  it("without the flag the keyed local case stays closed (the D-099b hole this flag fills)", async () => {
    const h = harness(
      { JUDGE_MODE: "dev-stub", GROQ_API_KEY: "k" },
      loadContent([], BUNDLED_FIXTURES_B64),
    );
    const today = await h.call(new Request("http://local/api/v1/day/today"));
    expect(today.status).toBe(404);
    const body = await json(today);
    expect((body.error as { code: string }).code).toBe("not_found");
    expect(JSON.stringify(body)).not.toContain(FIXTURE_DAY);
  });

  it("the flag alone is an allow signal, but a published day still wins and only the exact value 1 counts", async () => {
    // The flag is an explicit act (a --var on the dev command line) that no production path
    // can carry (the leak test below), so it stands on its own next to the stub signal.
    const h = harness(
      { ALLOW_FIXTURE_DAY: "1" },
      loadContent([], BUNDLED_FIXTURES_B64),
    );
    expect(
      (await h.call(new Request("http://local/api/v1/day/today"))).status,
    ).toBe(200);

    // A published day for today is served instead of the fixture, flag or not.
    const content = loadContent(
      [asB64(publishedDay(FIXTURE_DAY, 1))],
      BUNDLED_FIXTURES_B64,
    );
    const published = harness({ ALLOW_FIXTURE_DAY: "1" }, content);
    const today = await json(
      await published.call(new Request("http://local/api/v1/day/today")),
    );
    expect(today.contentVersion).toBe(`v-${FIXTURE_DAY}`);

    // Any other value is off: the production shape stays closed.
    for (const v of ["0", "true", "", "yes"]) {
      const off = harness(
        { ALLOW_FIXTURE_DAY: v },
        loadContent([], BUNDLED_FIXTURES_B64),
      );
      expect(
        (await off.call(new Request("http://local/api/v1/day/today"))).status,
        `ALLOW_FIXTURE_DAY=${JSON.stringify(v)}`,
      ).toBe(404);
    }
  });

  /** The leak check under test: null when the text is clean, a reason when it is not. */
  const flagLeak = (text: string): string | null => {
    for (const flag of ["ALLOW_FIXTURE_DAY", "PIN_FIXTURE_DAY"]) {
      if (text.includes(flag)) return `${flag} must never appear here`;
    }
    return null;
  };

  it("the flag never appears in wrangler.toml or any deploy script, and the dev script keeps JUDGE_MODE", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    // wrangler.toml covers the top-level vars and the whole production environment; the
    // deploy path today is `wrangler deploy --env production`, which reads exactly this file.
    expect(
      flagLeak(readFileSync(join(here, "..", "wrangler.toml"), "utf8")),
    ).toBeNull();
    const pkg = JSON.parse(
      readFileSync(join(here, "..", "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    for (const [name, script] of Object.entries(pkg.scripts)) {
      if (name === "dev") continue;
      expect(flagLeak(script), `scripts.${name}`).toBeNull();
    }
    // The dev script is the one place the flags may live, via --var, and it keeps the
    // JUDGE_MODE stub signal (D-100: not yet dropped).
    expect(pkg.scripts.dev).toContain("--var ALLOW_FIXTURE_DAY:1");
    expect(pkg.scripts.dev).toContain("--var JUDGE_MODE:dev-stub");
    expect(pkg.scripts.dev).toContain("--var PIN_FIXTURE_DAY:1");
  });

  it("failure path: a planted flag in the deploy config is caught", () => {
    const planted = '[env.production.vars]\nALLOW_FIXTURE_DAY = "1"\n';
    expect(flagLeak(planted)).not.toBeNull();
  });
});

describe("the PIN_FIXTURE_DAY dev-only day pin (P2-30)", () => {
  /** A published day for today, so the pin has something to override. */
  const publishedToday = () =>
    loadContent([asB64(publishedDay(FIXTURE_DAY, 1))], BUNDLED_FIXTURES_B64);

  it("serves the fixture day as today even when a day is published, and the day plays", async () => {
    const h = harness(
      { JUDGE_MODE: "dev-stub", PIN_FIXTURE_DAY: "1" },
      publishedToday(),
    );
    const today = await json(
      await h.call(new Request("http://local/api/v1/day/today")),
    );
    expect(today.dayId).toBe(FIXTURE_DAY);
    expect(today.contentVersion).toBe(fixtureDay().contentVersion);
    // The pinned day is open by id and playable end to end.
    expect(
      (await h.call(new Request(`http://local/api/v1/day/${FIXTURE_DAY}`)))
        .status,
    ).toBe(200);
    const scored = await json(await answer(h, 1, "Python"));
    expect(scored).toMatchObject({ kind: "scored" });
  });

  it("without the pin the published day still wins", async () => {
    const h = harness({ JUDGE_MODE: "dev-stub" }, publishedToday());
    const today = await json(
      await h.call(new Request("http://local/api/v1/day/today")),
    );
    expect(today.contentVersion).toBe(`v-${FIXTURE_DAY}`);
  });

  it("the pin alone is not a local-play signal: no published day means the empty-day path", async () => {
    const h = harness(
      { PIN_FIXTURE_DAY: "1" },
      loadContent([], BUNDLED_FIXTURES_B64),
    );
    const today = await h.call(new Request("http://local/api/v1/day/today"));
    expect(today.status).toBe(404);
    expect(JSON.stringify(await json(today))).not.toContain(FIXTURE_DAY);
  });

  it("production closes the pin: a planted flag changes nothing there", async () => {
    // The production env from the P2-07 tests, with the pin planted on top.
    const env = {
      ENVIRONMENT: "production",
      JUDGE_CHAIN: "groq:openai/gpt-oss-20b",
      SESSION_SALT_SEED: "f".repeat(64),
      GROQ_API_KEY: "test-key-not-real",
      CONTENT_SOURCE: "bundled",
      ACCESS_PASSPHRASE: "test-passphrase-not-a-secret",
      GATE_ENABLED: "0",
      PIN_FIXTURE_DAY: "1",
    };
    // With a published day for today, that day serves, never the fixture.
    const published = harness(env, publishedToday());
    const today = await json(
      await published.call(new Request("http://local/api/v1/day/today")),
    );
    expect(today.contentVersion).toBe(`v-${FIXTURE_DAY}`);
    // With no published day, the empty-day path holds and the fixture stays closed.
    const empty = harness(env, loadContent([], BUNDLED_FIXTURES_B64));
    const missing = await empty.call(
      new Request("http://local/api/v1/day/today"),
    );
    expect(missing.status).toBe(404);
    expect(JSON.stringify(await json(missing))).not.toContain(FIXTURE_DAY);
    const ans = await answer(empty, 1, "Python");
    expect(ans.status).toBe(404);
  });
});

describe("production config guard (P2-01)", () => {
  // A production env that passes every rule of src/prodguard.ts and the P2-19 gate rule.
  // Tests break one at a time. The passphrase is a fixture, never a real secret. The gate
  // switch is off here: these tests exercise the routes, and the gate-on behaviour (the
  // cookie, the page, the fail-closed rule) is gate.test.ts's subject.
  const CLEAN_PRODUCTION = {
    ENVIRONMENT: "production",
    JUDGE_CHAIN: "groq:openai/gpt-oss-20b",
    SESSION_SALT_SEED: "f".repeat(64),
    GROQ_API_KEY: "test-key-not-real",
    CONTENT_SOURCE: "bundled",
    ACCESS_PASSPHRASE: "test-passphrase-not-a-secret",
    GATE_ENABLED: "0",
  };

  it("a clean production env serves health", async () => {
    const h = harness(CLEAN_PRODUCTION);
    const res = await h.call(new Request("http://local/api/v1/health"));
    expect(res.status).toBe(200);
  });

  it("each broken rule fails health closed with the not-configured reply", async () => {
    const overrides: Record<string, string>[] = [
      { JUDGE_MODE: "dev-stub" },
      { JUDGE_CHAIN: "fixture" },
      { SESSION_SALT_SEED: "short" },
      { GROQ_API_KEY: "" },
      { CONTENT_SOURCE: "d1" },
    ];
    for (const over of overrides) {
      const h = harness({ ...CLEAN_PRODUCTION, ...over });
      const res = await h.call(new Request("http://local/api/v1/health"));
      expect(res.status, Object.keys(over).join(",")).toBe(500);
      const body = (await res.json()) as {
        error?: { message?: string };
      };
      expect(body.error?.message).toBe("The service is not configured.");
    }
  });

  it("a production request carrying JUDGE_MODE gets 500 on health and answer", async () => {
    const h = harness({ ...CLEAN_PRODUCTION, JUDGE_MODE: "dev-stub" });
    const health = await h.call(new Request("http://local/api/v1/health"));
    expect(health.status).toBe(500);
    const answered = await answer(h, 1, "groq");
    expect(answered.status).toBe(500);
  });
});

describe("production day rules (P2-07)", () => {
  // The production env from the P2-01 tests, repeated here because that describe owns its
  // copy. Every rule of src/prodguard.ts and the P2-19 gate rule passes. The gate switch
  // is off for the same reason as there: the gate itself is gate.test.ts's subject.
  const PRODUCTION = {
    ENVIRONMENT: "production",
    JUDGE_CHAIN: "groq:openai/gpt-oss-20b",
    SESSION_SALT_SEED: "f".repeat(64),
    GROQ_API_KEY: "test-key-not-real",
    CONTENT_SOURCE: "bundled",
    ACCESS_PASSPHRASE: "test-passphrase-not-a-secret",
    GATE_ENABLED: "0",
  };

  it("in production no route returns the bundled fixture day, even with the dev flag planted", async () => {
    // ALLOW_FIXTURE_DAY=1 is the strongest local-play signal; production must close anyway.
    const h = harness(
      { ...PRODUCTION, ALLOW_FIXTURE_DAY: "1" },
      loadContent([], BUNDLED_FIXTURES_B64),
    );
    const noFixture = (body: unknown): void => {
      expect(JSON.stringify(body)).not.toContain(FIXTURE_DAY);
    };
    const today = await h.call(new Request("http://local/api/v1/day/today"));
    expect(today.status).toBe(404);
    const todayBody = await json(today);
    expect((todayBody.error as { code: string }).code).toBe("not_found");
    expect((todayBody.error as { message: string }).message).toBe(
      "No day is open.",
    );
    noFixture(todayBody);
    const byId = await h.call(
      new Request(`http://local/api/v1/day/${FIXTURE_DAY}`),
    );
    expect(byId.status).toBe(404);
    noFixture(await json(byId));
    const sess = { "x-hebbel-session": sessionId(1) };
    const ans = await h.call(
      post(
        "/api/v1/answer",
        { dayId: FIXTURE_DAY, promptId: P(1), answer: "python", attempt: 1 },
        sess,
      ),
    );
    expect(ans.status).toBe(404);
    noFixture(await json(ans));
    const timedOut = await h.call(
      post("/api/v1/timeout", { dayId: FIXTURE_DAY, promptId: P(1) }, sess),
    );
    expect(timedOut.status).toBe(404);
    noFixture(await json(timedOut));
    const health = await json(
      await h.call(new Request("http://local/api/v1/health")),
    );
    expect(health).toMatchObject({ ok: false, contentVersion: "none" });
    noFixture(health);
  });

  it("a published day is served normally in production, and the grace window still opens yesterday just after 00:00 UTC", async () => {
    const content = loadContent([
      asB64(publishedDay("2026-12-01", 1)),
      asB64(publishedDay("2026-12-02", 2)),
    ]);
    const h = harness(PRODUCTION, content);
    h.setNow(new Date("2026-12-02T00:05:00Z"));
    const today = await json(
      await h.call(new Request("http://local/api/v1/day/today")),
    );
    expect(today.dayId).toBe("2026-12-02");
    // Yesterday is still open inside the grace window, and the day is playable.
    expect(
      (await h.call(new Request("http://local/api/v1/day/2026-12-01"))).status,
    ).toBe(200);
    const scored = await json(
      await h.call(
        post(
          "/api/v1/answer",
          {
            dayId: "2026-12-02",
            promptId: "2026-12-02-1",
            answer: "python",
            attempt: 1,
          },
          { "x-hebbel-session": sessionId(3) },
        ),
      ),
    );
    expect(scored).toMatchObject({ kind: "scored", display: "Python" });
    // After the grace window yesterday closes, today stays open.
    h.setNow(new Date("2026-12-02T00:11:00Z"));
    const closed = await h.call(
      new Request("http://local/api/v1/day/2026-12-01"),
    );
    expect(closed.status).toBe(404);
    expect(((await json(closed)).error as { code: string }).code).toBe(
      "day_not_open",
    );
    expect(
      (await h.call(new Request("http://local/api/v1/day/today"))).status,
    ).toBe(200);
  });

  it("logs one no_day_open event per isolate start and one per empty /day/today request, no more", async () => {
    const h = harness(PRODUCTION, loadContent([], BUNDLED_FIXTURES_B64));
    const cap = capture();
    try {
      expect(
        (await h.call(new Request("http://local/api/v1/day/today"))).status,
      ).toBe(404);
      expect(
        (await h.call(new Request("http://local/api/v1/day/today"))).status,
      ).toBe(404);
      // Another route in the same isolate adds no further no_day_open line.
      expect(
        (await h.call(new Request("http://local/api/v1/health"))).status,
      ).toBe(200);
    } finally {
      cap.restore();
    }
    const events = cap.lines
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((e) => e.event === "no_day_open");
    expect(events).toHaveLength(3);
    expect(events[0]?.route).toBe("startup");
    expect(events[1]?.route).toBe("/api/v1/day/today");
    expect(events[2]?.route).toBe("/api/v1/day/today");
  });
});

describe("POST answer", () => {
  it("scores an exact and an alias match, and projects only the public fields", async () => {
    const h = harness();
    const r = await answer(h, 1, "Python");
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body).toMatchObject({
      kind: "scored",
      tier: "slop",
      points: 5,
      display: "Python",
      scoredBy: "exact",
      contentVersion: "fixture-1",
    });
    const text = JSON.stringify(body);
    for (const leak of [
      "aliases",
      "sources",
      "reason",
      "estShare",
      "matched",
      'py"',
      "python.org",
    ]) {
      expect(text).not.toContain(leak);
    }
    expect((body.rarity as { estimated: boolean }).estimated).toBe(true);
    const alias = await json(await answer(h, 2, "py"));
    expect(alias).toMatchObject({
      kind: "scored",
      scoredBy: "alias",
      display: "Python",
    });
  });

  it("returns the stored result on a repeat (one scored attempt per prompt per session)", async () => {
    const h = harness();
    await answer(h, 1, "elixir");
    expect(h.providerCalls()).toBe(1);
    const again = await json(await answer(h, 1, "rust"));
    expect(again.kind).toBe("locked");
    expect((again.previous as { tier: string }).tier).toBe("fine");
    expect(h.providerCalls()).toBe(1);
    expect(await count("answer_counts")).toBe(1);
    expect(await count("submissions")).toBe(1);
  });

  it("caches a judge result: the next session is served from the cache with no judge call", async () => {
    const h = harness();
    const first = await json(await answer(h, 1, "elixir"));
    expect(first).toMatchObject({
      kind: "scored",
      scoredBy: "judge",
      tier: "fine",
      display: null,
    });
    const second = await json(await answer(h, 2, "elixir"));
    expect(second).toMatchObject({
      kind: "scored",
      scoredBy: "cache",
      tier: "fine",
    });
    expect(h.providerCalls()).toBe(1);
    expect(await count("score_cache")).toBe(1);
  });

  it("D-021: a judge hall verdict is scored for this request only and never cached", async () => {
    const h = harness();
    const first = await json(await answer(h, 1, "bananas"));
    expect(first).toMatchObject({
      kind: "scored",
      tier: "hall",
      points: 0,
      scoredBy: "judge",
    });
    expect(await count("score_cache")).toBe(0);
    const second = await json(await answer(h, 2, "bananas"));
    expect(second).toMatchObject({
      kind: "scored",
      tier: "hall",
      scoredBy: "judge",
    });
    expect(h.providerCalls()).toBe(2);
    expect(await count("score_cache")).toBe(0);
  });

  it("B-03: a wrong answer carries no accepted answer, on the reply or on its locked repeat", async () => {
    const h = harness();
    const wrong = await json(await answer(h, 1, "bananas"));
    expect(wrong).toMatchObject({ kind: "scored", tier: "hall" });
    // The reveal list is the accepted answers by share, so a wrong answer carries none:
    // the browser gets what the card draws (tier, points, share line, explanation).
    expect((wrong.rarity as { top: unknown[] }).top).toEqual([]);
    // The fixture explanation names no answer, so the whole body can be scanned.
    const body = JSON.stringify(wrong);
    for (const accepted of ["Python", "JavaScript", "Rust", "Nim"]) {
      expect(body, accepted).not.toContain(accepted);
    }
    // The locked repeat of the same wrong answer (a second send on a scored prompt)
    // carries the stored result: it strips the list the same way.
    const again = await json(await answer(h, 1, "rust"));
    expect(again).toMatchObject({ kind: "locked" });
    const previous = again.previous as {
      tier: string;
      rarity: { top: unknown[] };
    };
    expect(previous.tier).toBe("hall");
    expect(previous.rarity.top).toEqual([]);
    expect(JSON.stringify(again)).not.toContain("Python");
  });

  it("B-03: a matched answer keeps the reveal list (the design-allowed reveal on a hit)", async () => {
    const h = harness();
    const hit = await json(await answer(h, 1, "Python"));
    expect(hit).toMatchObject({ kind: "scored", tier: "slop" });
    const top = (hit.rarity as { top: { display: string }[] }).top;
    expect(top.length).toBeGreaterThan(0);
    expect(top[0]?.display).toBe("Python");
  });

  it("D-021: a stale bank hit above the curated tier is served at the curated tier", async () => {
    const h = harness();
    // Stored as frontier, but the curated tier for Python is slop.
    await kit.db
      .prepare(
        "INSERT INTO bank (prompt_id, norm, kind, tier, matched_answer_id) VALUES (?, ?, 'scored', 'frontier', 'python')",
      )
      .bind(P(1), "snake language")
      .run();
    const r = await json(await answer(h, 1, "snake language"));
    expect(r).toMatchObject({
      kind: "scored",
      scoredBy: "bank",
      tier: "slop",
      display: "Python",
    });
    expect(h.providerCalls()).toBe(0);
    // A bank entry stored below the curated tier keeps the stored tier.
    await kit.db
      .prepare(
        "INSERT INTO bank (prompt_id, norm, kind, tier, matched_answer_id) VALUES (?, ?, 'scored', 'slop', 'nim')",
      )
      .bind(P(1), "tiny nim thing")
      .run();
    const low = await json(await answer(h, 2, "tiny nim thing"));
    expect(low).toMatchObject({
      scoredBy: "bank",
      tier: "slop",
      display: "Nim",
    });
  });

  it("D-011: says why a no_signal happened (budget_exhausted, judge_unavailable, low_confidence)", async () => {
    const budget = harness({ ...LOCAL_PLAY, DAILY_JUDGE_BUDGET: "0" });
    expect(await json(await answer(budget, 1, "elixir"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 3,
      reason: "budget_exhausted",
    });
    expect(budget.providerCalls()).toBe(0);

    const h = harness();
    expect(await json(await answer(h, 2, "something unscripted"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 3,
      reason: "judge_unavailable",
    });
    expect(await json(await answer(h, 3, "asdfgh"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "low_confidence",
    });
  });

  const lockRow = () =>
    kit.db
      .prepare("SELECT no_signal_count AS n, last_reason AS r FROM locks")
      .all<{ n: number; r: string | null }>()
      .then((r) => r.results);

  it("D-043: a judge outage does not use up an attempt, and the player can retry once it is back", async () => {
    const h = harness();
    h.setJudgeDown(true);
    for (let i = 0; i < 3; i++) {
      expect(await json(await answer(h, 1, "elixir"))).toEqual({
        kind: "no_signal",
        attemptsLeft: 3,
        reason: "judge_unavailable",
      });
    }
    h.setJudgeDown(false);
    const fourth = await json(await answer(h, 1, "elixir"));
    expect(fourth.kind).toBe("scored");
  });

  it("D-043: budget_exhausted does not count either, and scoring resumes with budget", async () => {
    const dry = harness({ ...LOCAL_PLAY, DAILY_JUDGE_BUDGET: "0" });
    for (let i = 0; i < 5; i++) {
      expect(await json(await answer(dry, 1, "elixir"))).toEqual({
        kind: "no_signal",
        attemptsLeft: 3,
        reason: "budget_exhausted",
      });
    }
    expect(dry.providerCalls()).toBe(0);
    const funded = harness();
    expect((await json(await answer(funded, 1, "elixir"))).kind).toBe("scored");
  });

  it("D-043: an outage reply writes nothing to the lock row", async () => {
    const h = harness();
    h.setJudgeDown(true);
    await answer(h, 1, "elixir");
    expect(await count("locks")).toBe(0);

    h.setJudgeDown(false);
    await answer(h, 1, "asdfgh"); // low_confidence, counts
    h.setJudgeDown(true);
    await answer(h, 1, "elixir");
    await answer(h, 1, "elixir");
    expect(await lockRow()).toEqual([{ n: 1, r: "low_confidence" }]);
  });

  it("D-043: an outage carries the unchanged remaining count, not a constant", async () => {
    const h = harness();
    const left = async (text: string) =>
      (await json(await answer(h, 1, text))).attemptsLeft;
    expect(await left("asdfgh")).toBe(2);
    h.setJudgeDown(true);
    const out = await json(await answer(h, 1, "elixir"));
    expect(out).toEqual({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "judge_unavailable",
    });
    h.setJudgeDown(false);
    expect(await left("asdfgh")).toBe(1);
  });

  it("D-043: at the limit the last player reason is reported, never an outage reason", async () => {
    const h = harness();
    for (let i = 0; i < 3; i++) await answer(h, 1, "asdfgh");
    h.setJudgeDown(true);
    const calls = h.providerCalls();
    expect(await json(await answer(h, 1, "elixir"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 0,
      reason: "low_confidence",
    });
    expect(h.providerCalls()).toBe(calls);
  });

  it("counts no_signal retries on the server and stops calling the judge after the last one", async () => {
    const h = harness();
    const attempts: unknown[] = [];
    for (const a of [1, 1, 1]) {
      // The client's attempt number is ignored: the server counts.
      attempts.push(
        (await json(await answer(h, 1, "asdfgh", 1, { attempt: a })))
          .attemptsLeft,
      );
    }
    expect(attempts).toEqual([2, 1, 0]);
    const calls = h.providerCalls();
    const fourth = await json(await answer(h, 1, "elixir"));
    expect(fourth).toEqual({
      kind: "no_signal",
      attemptsLeft: 0,
      reason: "low_confidence",
    });
    expect(h.providerCalls()).toBe(calls);
  });

  it("spends the judge budget by chain run, atomically", async () => {
    const h = harness({ ...LOCAL_PLAY, DAILY_JUDGE_BUDGET: "2" });
    await answer(h, 1, "elixir");
    await answer(h, 2, "bananas");
    // P2-37: "asdfgh" is guarded before the judge and spends nothing, so the probe
    // here is the near-mash "asdfgu", which still reaches the budget gate.
    const third = await json(await answer(h, 3, "asdfgu"));
    expect(third.reason).toBe("budget_exhausted");
    const row = await kit.db
      .prepare("SELECT used FROM judge_budget")
      .first<{ used: number }>();
    expect(row?.used).toBe(2);
  });

  it("keeps the lock inside the grace window by hashing with the prompt's day, not the clock", async () => {
    const content = loadContent([
      asB64(publishedDay("2026-12-01", 1)),
      asB64(publishedDay("2026-12-02", 2)),
    ]);
    const h = harness({}, content);
    h.setNow(new Date("2026-12-01T23:59:00Z"));
    const ask = () =>
      h.call(
        post(
          "/api/v1/answer",
          {
            dayId: "2026-12-01",
            promptId: "2026-12-01-1",
            answer: "python",
            attempt: 1,
          },
          { "x-hebbel-session": sessionId(7) },
        ),
      );
    expect((await json(await ask())).kind).toBe("scored");
    h.setNow(new Date("2026-12-02T00:05:00Z"));
    expect((await json(await ask())).kind).toBe("locked");
  });

  it("stores only a hash of the session id", async () => {
    const h = harness();
    await answer(h, 9, "python");
    await h.call(
      post(
        "/api/v1/report",
        { dayId: FIXTURE_DAY, promptId: P(1), answer: "python" },
        { "x-hebbel-session": sessionId(9) },
      ),
    );
    for (const table of ["locks", "submissions", "reports"]) {
      const rows = await kit.db.prepare(`SELECT * FROM ${table}`).all();
      expect(JSON.stringify(rows.results)).not.toContain(sessionId(9));
    }
    const lock = await kit.db
      .prepare("SELECT session_hash FROM locks")
      .first<{ session_hash: string }>();
    expect(lock?.session_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("uses real percentages once RARITY_MIN_SAMPLES distinct sessions are in", async () => {
    const h = harness({ ...LOCAL_PLAY, RARITY_MIN_SAMPLES: "3" });
    const a = await json(await answer(h, 1, "python"));
    expect((a.rarity as { estimated: boolean }).estimated).toBe(true);
    await answer(h, 2, "py");
    const c = await json(await answer(h, 3, "java"));
    const rarity = c.rarity as {
      estimated: boolean;
      sharePct: number;
      top: { display: string; pct: number }[];
    };
    expect(rarity.estimated).toBe(false);
    expect(rarity.sharePct).toBeCloseTo(33.3, 1);
    expect(rarity.top[0]).toEqual({ display: "Python", pct: 66.7 });
    // The same listed answer counts once whatever alias was typed, and counts distinct sessions.
    expect(await count("answer_counts")).toBe(2);
  });
});

describe("no_signal suggestion (contract change 6)", () => {
  const ON = { JUDGE_MODE: "dev-stub" };

  type DayAnswer = Day["prompts"][number]["answers"][number];

  const extra = (
    id: string,
    display: string,
    tier: DayAnswer["tier"],
  ): DayAnswer => ({
    id,
    display,
    aliases: [],
    tier,
    estShare: 0.01,
    sources: [{ url: "https://example.com/" }],
    origin: "curated",
  });

  /**
   * The fixture day with the first prompt's answers replaced: Zeta and Zetax (a tie pair),
   * gpt-5 (a digit-guard pair with the typed gpt-4o) and nine far-away fillers, so the
   * closest-answer helper has a tie and a digit-guard case to refuse.
   */
  function dayWithTieAnswers(): Day {
    const d = fixtureDay();
    const fillers = (d.prompts[1]?.answers ?? []).slice(0, 9).map((a) => ({
      ...a,
      aliases: [],
    }));
    const answers = [
      extra("zeta", "Zeta", "baseline"),
      extra("zetax", "Zetax", "fine"),
      extra("gpt-5", "gpt-5", "fine"),
      ...fillers,
    ];
    return {
      ...d,
      prompts: d.prompts.map((p) => (p.position === 1 ? { ...p, answers } : p)),
    };
  }

  const scriptedRefusals = {
    ...FIXTURE_JUDGE_SCRIPT,
    zetay: {
      valid: false,
      matchedDisplay: null,
      tier: null,
      confidence: 0.4,
      reason: "unclear",
    },
    "gpt-4o": {
      valid: false,
      matchedDisplay: null,
      tier: null,
      confidence: 0.4,
      reason: "unclear",
    },
  };

  const bankNoSignal = async (promptId: string, norm: string) =>
    kit.db
      .prepare(
        "INSERT INTO bank (prompt_id, norm, kind, tier, matched_answer_id) VALUES (?, ?, 'no_signal', NULL, NULL)",
      )
      .bind(promptId, norm)
      .run();

  it("a scripted no-signal answer with no close listed answer gets no suggestion", async () => {
    const h = harness(ON);
    // asdfgh is scripted low_confidence and no chip is within the loose distance.
    expect(await json(await answer(h, 1, "asdfgh"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "low_confidence",
    });
  });

  it("a no_signal bank entry with a close listed answer gets the suggestion", async () => {
    const h = harness(ON);
    await bankNoSignal(P(4), "nevdia");
    expect(await json(await answer(h, 1, "nevdia", 4))).toEqual({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
      suggestion: "Nvidia",
    });
  });

  it("the suggestion is computed only under the dev-stub flag", async () => {
    // Flag off, so the fixture day would not stand in (D-029): a published day for today
    // keeps the prompt reachable while the suggestion stays suppressed.
    const h = harness({}, loadContent([asB64(publishedDay(FIXTURE_DAY, 1))]));
    await bankNoSignal(P(4), "nevdia");
    // Same bank entry, flag off: the counted reply carries no suggestion.
    expect(await json(await answer(h, 1, "nevdia", 4))).toEqual({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
    });
  });

  it("a tie between two listed answers suggests nothing", async () => {
    const h = harness(
      ON,
      loadContent([asB64(dayWithTieAnswers())]),
      scriptedRefusals,
    );
    // "zetay" is 1 edit from Zeta and Zetax alike: no safe pick, so no suggestion.
    expect(await json(await answer(h, 1, "zetay"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "low_confidence",
    });
  });

  it("the D-007 digit guard refuses the suggestion", async () => {
    const h = harness(
      ON,
      loadContent([asB64(dayWithTieAnswers())]),
      scriptedRefusals,
    );
    expect(await json(await answer(h, 1, "gpt-4o"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "low_confidence",
    });
  });

  it("the outage replies never carry a suggestion", async () => {
    const down = harness(ON);
    down.setJudgeDown(true);
    expect(await json(await answer(down, 1, "elixir"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 3,
      reason: "judge_unavailable",
    });
    const dry = harness({ ...ON, DAILY_JUDGE_BUDGET: "0" });
    expect(await json(await answer(dry, 1, "elixir"))).toEqual({
      kind: "no_signal",
      attemptsLeft: 3,
      reason: "budget_exhausted",
    });
  });

  it("the replies with no attempts left never carry a suggestion", async () => {
    const h = harness(ON);
    await bankNoSignal(P(4), "nevdia");
    // The first two counted replies suggest; the last one, with no attempt left, does not.
    expect(await json(await answer(h, 1, "nevdia", 4))).toMatchObject({
      attemptsLeft: 2,
      suggestion: "Nvidia",
    });
    expect(await json(await answer(h, 1, "nevdia", 4))).toMatchObject({
      attemptsLeft: 1,
      suggestion: "Nvidia",
    });
    expect(await json(await answer(h, 1, "nevdia", 4))).toEqual({
      kind: "no_signal",
      attemptsLeft: 0,
      reason: "unrecognised",
    });
    // The lock-exhausted reply, built before any scoring, stays suggestion-free too.
    expect(await json(await answer(h, 1, "nevdia", 4))).toEqual({
      kind: "no_signal",
      attemptsLeft: 0,
      reason: "unrecognised",
    });
  });
});

describe("validation, errors and limits", () => {
  it("rejects unknown fields, bad JSON, a missing session header and an unknown prompt", async () => {
    const h = harness();
    const sess = { "x-hebbel-session": sessionId(1) };
    const body = {
      dayId: FIXTURE_DAY,
      promptId: P(1),
      answer: "python",
      attempt: 1,
    };
    const err = async (r: Response) =>
      ((await json(r)).error as { code: string }).code;
    expect(
      await err(
        await h.call(
          post("/api/v1/answer", { ...body, tier: "frontier" }, sess),
        ),
      ),
    ).toBe("bad_request");
    expect(await err(await h.call(post("/api/v1/answer", "{nope", sess)))).toBe(
      "bad_request",
    );
    expect(
      await err(
        await h.call(post("/api/v1/answer", { ...body, answer: "" }, sess)),
      ),
    ).toBe("bad_request");
    expect(
      await err(
        await h.call(
          post("/api/v1/answer", { ...body, answer: "x".repeat(61) }, sess),
        ),
      ),
    ).toBe("bad_request");
    expect(await err(await h.call(post("/api/v1/answer", body)))).toBe(
      "bad_request",
    );
    expect(
      await err(
        await h.call(
          post("/api/v1/answer", { ...body, promptId: "nope" }, sess),
        ),
      ),
    ).toBe("not_found");
    expect(
      await err(
        await h.call(
          post("/api/v1/answer", { ...body, dayId: "2020-01-01" }, sess),
        ),
      ),
    ).toBe("not_found");
    expect(
      await err(
        await h.call(post("/api/v1/timeout", { dayId: FIXTURE_DAY }, sess)),
      ),
    ).toBe("bad_request");
    expect(
      await err(
        await h.call(
          post("/api/v1/report", { ...body, note: "n".repeat(281) }, sess),
        ),
      ),
    ).toBe("bad_request");
    expect(h.providerCalls()).toBe(0);
  });

  it("rejects bodies over 2 KB, with or without a content-length header", async () => {
    const h = harness();
    const sess = { "x-hebbel-session": sessionId(1) };
    const big = JSON.stringify({
      dayId: FIXTURE_DAY,
      promptId: P(1),
      answer: "a",
      attempt: 1,
      pad: "x".repeat(3000),
    });
    const declared = await h.call(post("/api/v1/answer", big, sess));
    expect(declared.status).toBe(413);
    expect(((await json(declared)).error as { code: string }).code).toBe(
      "payload_too_large",
    );
    const stream = new ReadableStream<Uint8Array>({
      start(ctl) {
        const bytes = new TextEncoder().encode(big);
        ctl.enqueue(bytes.slice(0, 1500));
        ctl.enqueue(bytes.slice(1500));
        ctl.close();
      },
    });
    const chunked = new Request("http://local/api/v1/answer", {
      method: "POST",
      headers: { "content-type": "application/json", ...sess },
      body: stream,
      // @ts-expect-error duplex is required for a streamed body in Node and is not in the DOM types
      duplex: "half",
    });
    expect((await h.call(chunked)).status).toBe(413);
  });

  it("rate-limits per session and per IP, with retryAfterSec", async () => {
    const h = harness({
      ...LOCAL_PLAY,
      RATE_LIMIT_SESSION_PER_MIN: "2",
      RATE_LIMIT_IP_PER_MIN: "3",
    });
    const sess = (n: number) => ({
      "x-hebbel-session": sessionId(n),
      "cf-connecting-ip": "203.0.113.9",
    });
    const body = {
      dayId: FIXTURE_DAY,
      promptId: P(1),
      answer: "python",
      attempt: 1,
    };
    expect((await h.call(post("/api/v1/answer", body, sess(1)))).status).toBe(
      200,
    );
    expect((await h.call(post("/api/v1/answer", body, sess(1)))).status).toBe(
      200,
    );
    const limited = await h.call(post("/api/v1/answer", body, sess(1)));
    expect(limited.status).toBe(429);
    const e = (await json(limited)).error as {
      code: string;
      retryAfterSec: number;
    };
    expect(e.code).toBe("rate_limited");
    expect(e.retryAfterSec).toBeGreaterThan(0);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    // A different session, same IP: the third IP hit passes, the fourth does not.
    expect((await h.call(post("/api/v1/answer", body, sess(2)))).status).toBe(
      429,
    );
    // The IP is never stored.
    for (const t of ["locks", "submissions", "reports"]) {
      expect(
        JSON.stringify(
          (await kit.db.prepare(`SELECT * FROM ${t}`).all()).results,
        ),
      ).not.toContain("203.0.113.9");
    }
  });

  it("answers an unknown route and a broken config in the error shape", async () => {
    const h = harness();
    const nf = await h.call(new Request("http://local/api/v1/nope"));
    expect(nf.status).toBe(404);
    expect(((await json(nf)).error as { code: string }).code).toBe("not_found");

    const app = createApp({
      now: () => NOON,
      content: loadContent([], BUNDLED_FIXTURES_B64),
    });
    const broken = await app.fetch(new Request("http://local/api/v1/health"), {
      ...testEnv(kit.db),
      SESSION_SALT_SEED: "",
    });
    expect(broken.status).toBe(500);
    const body = await json(broken);
    expect((body.error as { code: string }).code).toBe("internal");
    expect(JSON.stringify(body)).not.toContain("SESSION_SALT_SEED");
  });
});

describe("timeout, report and health", () => {
  it("returns signal_lost with top answers only, and closes the prompt", async () => {
    const h = harness();
    const sess = { "x-hebbel-session": sessionId(1) };
    const r = await h.call(
      post("/api/v1/timeout", { dayId: FIXTURE_DAY, promptId: P(1) }, sess),
    );
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body.kind).toBe("signal_lost");
    const rarity = body.rarity as {
      sharePct: number | null;
      top: { display: string }[];
    };
    expect(rarity.sharePct).toBeNull();
    expect(rarity.top[0]?.display).toBe("Python");
    const after = await answer(h, 1, "python");
    expect(after.status).toBe(400);
  });

  it("does not undo a scored answer when a late timeout arrives", async () => {
    const h = harness();
    await answer(h, 1, "python");
    await h.call(
      post(
        "/api/v1/timeout",
        { dayId: FIXTURE_DAY, promptId: P(1) },
        { "x-hebbel-session": sessionId(1) },
      ),
    );
    expect((await json(await answer(h, 1, "java"))).kind).toBe("locked");
  });

  it("accepts a report with 202 and no body", async () => {
    const h = harness();
    const r = await h.call(
      post(
        "/api/v1/report",
        {
          dayId: FIXTURE_DAY,
          promptId: P(1),
          answer: "Elixir ",
          note: "should be baseline",
        },
        { "x-hebbel-session": sessionId(1) },
      ),
    );
    expect(r.status).toBe(202);
    expect(await r.text()).toBe("");
    const row = await kit.db
      .prepare("SELECT norm, note FROM reports")
      .first<{ norm: string; note: string }>();
    expect(row).toEqual({ norm: "elixir", note: "should be baseline" });
  });

  it("stores a cleaned note: bidi overrides and zero-width characters are stripped (P2-07)", async () => {
    const h = harness();
    const r = await h.call(
      post(
        "/api/v1/report",
        {
          dayId: FIXTURE_DAY,
          promptId: P(1),
          answer: "python",
          note: `${cp(0x202e)}should${cp(0x200b)} be${cp(0x200e)} baseline${cp(0xfeff)}`,
        },
        { "x-hebbel-session": sessionId(2) },
      ),
    );
    expect(r.status).toBe(202);
    const row = await kit.db
      .prepare("SELECT note FROM reports")
      .first<{ note: string | null }>();
    expect(row?.note).toBe("should be baseline");
  });

  it("a note made only of hostile characters stores null, and the length limit is enforced before cleaning", async () => {
    const h = harness();
    const sess = { "x-hebbel-session": sessionId(3) };
    const send = (note: string) =>
      h.call(
        post(
          "/api/v1/report",
          { dayId: FIXTURE_DAY, promptId: P(1), answer: "python", note },
          sess,
        ),
      );
    const hostile = cp(
      0x200e,
      0x200f,
      0x202a,
      0x202e,
      0x2066,
      0x2069,
      0x200b,
      0x200c,
      0x200d,
      0xfeff,
      0,
      0x7f,
    );
    expect((await send(hostile)).status).toBe(202);
    // 281 raw characters: refused by the schema even though cleaning would shrink
    // the note far below the limit.
    expect((await send(cp(0x200b).repeat(281))).status).toBe(400);
    // 280 raw characters: passes the schema and cleans shorter.
    expect(
      (await send(`${"a".repeat(270)}${cp(0x200b).repeat(10)}`)).status,
    ).toBe(202);
    const rows = await kit.db
      .prepare("SELECT note FROM reports ORDER BY rowid")
      .all<{ note: string | null }>();
    expect(rows.results.map((r) => r.note)).toEqual([null, "a".repeat(270)]);
  });

  it("reports health with the judge chain and the content version", async () => {
    const h = harness();
    const r = await h.call(new Request("http://local/api/v1/health"));
    expect(await json(r)).toEqual({
      ok: true,
      contentVersion: "fixture-1",
      judge: [{ provider: "fixture", healthy: true }],
    });
  });
});

describe("bundled content", () => {
  it("validates with the contract schema and has the fixture day", () => {
    const set = loadContent([], BUNDLED_FIXTURES_B64);
    expect(set.fixture?.prompts).toHaveLength(7);
  });
});

describe("share-image route mount (D-050)", () => {
  it("serves the strip svg from the same app as the API", async () => {
    const h = harness();
    const r = await h.call(
      new Request(
        "http://local/og/strip.svg?t=hall,slop,baseline,fine,emergent,frontier,none&n=12",
      ),
    );
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(await r.text()).toContain("<svg");
  });

  it("rejects bad strip input with 400 and no-store", async () => {
    const h = harness();
    const r = await h.call(
      new Request("http://local/og/strip.svg?t=not-a-tier&n=12"),
    );
    expect(r.status).toBe(400);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("leaves unknown paths to the api 404, not the image route", async () => {
    const h = harness();
    const r = await h.call(new Request("http://local/og/nothing.svg"));
    expect(r.status).toBe(404);
    const body = (await json(r)) as { error?: { code?: string } };
    expect(body.error?.code).toBe("not_found");
  });
});

describe("observability events (P2-04)", () => {
  const CANARY_ANSWER = "canary-zq81";
  const CANARY_SESSION = "dec0de81-dec0-4ec0-8ec0-dec0de81dec0";
  const CANARY_IP = "198.51.100.81";
  const CANARY_AGENT = "canary-agent-zq81/1.0";
  const CANARY_NOTE = "canary-note-zq81";
  const CANARIES = [
    CANARY_ANSWER,
    CANARY_SESSION,
    CANARY_IP,
    CANARY_AGENT,
    CANARY_NOTE,
  ];

  const canaryHeaders = {
    "x-hebbel-session": CANARY_SESSION,
    "cf-connecting-ip": CANARY_IP,
    "user-agent": CANARY_AGENT,
  };

  it("never logs the answer, session id, IP, user agent or report note", async () => {
    const h = harness();
    const cap = capture();
    try {
      const answered = await h.call(
        post(
          "/api/v1/answer",
          {
            dayId: FIXTURE_DAY,
            promptId: P(1),
            answer: CANARY_ANSWER,
            attempt: 1,
          },
          canaryHeaders,
        ),
      );
      expect(answered.status).toBe(200);
      const timedOut = await h.call(
        post(
          "/api/v1/timeout",
          { dayId: FIXTURE_DAY, promptId: P(2) },
          canaryHeaders,
        ),
      );
      expect(timedOut.status).toBe(200);
      const reported = await h.call(
        post(
          "/api/v1/report",
          {
            dayId: FIXTURE_DAY,
            promptId: P(3),
            answer: CANARY_ANSWER,
            note: CANARY_NOTE,
          },
          canaryHeaders,
        ),
      );
      expect(reported.status).toBe(202);
      // A raw path with player input: the log must carry the pattern, not the path.
      const badDay = await h.call(
        new Request("http://local/api/v1/day/canary-zq81", {
          headers: canaryHeaders,
        }),
      );
      expect(badDay.status).toBe(400);
    } finally {
      cap.restore();
    }
    expect(cap.lines.length).toBeGreaterThan(0);
    for (const line of cap.lines) {
      for (const canary of CANARIES) {
        expect(line).not.toContain(canary);
      }
    }
  });

  it("emits a request event per response and an answer event with a stage", async () => {
    const h = harness();
    const cap = capture();
    try {
      const res = await answer(h, 1, "elixir");
      expect(res.status).toBe(200);
    } finally {
      cap.restore();
    }
    const events = cap.lines.map(
      (l) => JSON.parse(l) as Record<string, unknown>,
    );
    const request = events.find((e) => e.event === "request");
    expect(request).toBeDefined();
    expect(request?.route).toBe("/api/v1/answer");
    expect(request?.status).toBe(200);
    expect(typeof request?.ms).toBe("number");
    const scored = events.find((e) => e.event === "answer");
    expect(scored).toBeDefined();
    expect(scored?.stage).toBe("judge");
    expect(scored?.dayId).toBe(FIXTURE_DAY);
    expect(scored?.promptId).toBe(P(1));
    expect(typeof scored?.judgeMs).toBe("number");
  });

  it("logs the no_signal stage with the public reason", async () => {
    const h = harness();
    const cap = capture();
    try {
      const res = await answer(h, 1, "asdfgh");
      expect(res.status).toBe(200);
    } finally {
      cap.restore();
    }
    const events = cap.lines.map(
      (l) => JSON.parse(l) as Record<string, unknown>,
    );
    const noSignal = events.find((e) => e.event === "answer");
    expect(noSignal?.stage).toBe("no_signal");
    expect(noSignal?.reason).toBe("low_confidence");
  });

  it("maps a repeat answer on a scored prompt to the locked stage", async () => {
    const h = harness();
    await answer(h, 1, "elixir");
    const cap = capture();
    try {
      const res = await answer(h, 1, "another answer");
      expect(res.status).toBe(200);
    } finally {
      cap.restore();
    }
    const events = cap.lines.map(
      (l) => JSON.parse(l) as Record<string, unknown>,
    );
    const locked = events.find((e) => e.event === "answer");
    expect(locked?.stage).toBe("locked");
  });

  it("logs no_day_open when no day is open", async () => {
    // Production shape: no published day covers the date, so the empty-day path holds.
    const h = harness({});
    const cap = capture();
    try {
      const res = await h.call(new Request("http://local/api/v1/day/today"));
      expect(res.status).toBe(404);
    } finally {
      cap.restore();
    }
    const events = cap.lines.map(
      (l) => JSON.parse(l) as Record<string, unknown>,
    );
    // P2-07 added a per-isolate-start no_day_open line (route "startup"); this test is
    // about the per-request one, so select by route.
    const noDay = events.find(
      (e) => e.event === "no_day_open" && e.route === "/api/v1/day/today",
    );
    expect(noDay).toBeDefined();
    expect(noDay?.route).toBe("/api/v1/day/today");
    expect(noDay?.status).toBe(404);
  });

  it("logs an error event with the error class, and the request line with status 500", async () => {
    // A broken DB binding makes the lock read throw: the reply is the generic 500 and the
    // log names the error class only, never the message.
    const app = createApp({
      now: () => NOON,
      content: loadContent([], BUNDLED_FIXTURES_B64),
    });
    const brokenDb = {
      prepare: () => {
        throw new Error("canary-db-zq81");
      },
    };
    const env = {
      ...BASE_ENV,
      ...LOCAL_PLAY,
      DB: brokenDb,
    } as unknown as ApiEnv;
    const cap = capture();
    try {
      const res = await app.fetch(
        post(
          "/api/v1/answer",
          { dayId: FIXTURE_DAY, promptId: P(1), answer: "elixir", attempt: 1 },
          { "x-hebbel-session": sessionId(9) },
        ),
        env,
      );
      expect(res.status).toBe(500);
    } finally {
      cap.restore();
    }
    // The plain-text "api error <class>" line is not JSON; only the event lines parse.
    const events = cap.lines
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const error = events.find((e) => e.event === "error");
    expect(error).toBeDefined();
    expect(error?.route).toBe("/api/v1/answer");
    expect(error?.status).toBe(500);
    expect(error?.reason).toBe("Error");
    const request = events.find((e) => e.event === "request");
    expect(request?.status).toBe(500);
    for (const line of cap.lines) {
      expect(line).not.toContain("canary-db-zq81");
    }
  });
});

describe("stats route mount (P2-61)", () => {
  it("serves the open arm for the fixture day with no session header and no-store", async () => {
    const h = harness();
    await answer(h, 1, "python");
    const res = await h.call(
      new Request(`http://local/api/v1/stats/${FIXTURE_DAY}`),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await json(res);
    expect(body.dayClosed).toBe(false);
    expect(body.players).toBe(1);
    expect(body.percentile).toBeNull();
    expect("mostCommon" in body).toBe(false);
  });

  it("answers 404 not_found for an unknown day through the same app", async () => {
    const res = await harness().call(
      new Request("http://local/api/v1/stats/2020-01-01"),
    );
    expect(res.status).toBe(404);
  });
});
