import {
  type Day,
  DaySchema,
  StatsResponseSchema,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createApp } from "../app";
import { BUNDLED_FIXTURES_B64 } from "../content/bundled.generated";
import type { ContentSet } from "../content/days";
import { listedKey, unlistedKey } from "../rarity";
import { hashSession } from "../session";
import { closeLock, recordScored } from "../storage/sessions";
import {
  BASE_ENV,
  openDb,
  post,
  resetDb,
  sessionId,
  type TestDb,
  testEnv,
} from "../testkit";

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

const DAY = "2026-12-01";
const NEXT = "2026-12-02";
const day1 = publishedDay(DAY, 1);
const day2 = publishedDay(NEXT, 2);
const content = (): ContentSet => ({
  days: new Map([
    [DAY, day1],
    [NEXT, day2],
  ]),
  fixture: null,
});

const NOON = new Date("2026-12-01T12:00:00Z");
/** The default grace window is 10 minutes after the reset, so DAY closes at this instant. */
const GRACE_END = new Date("2026-12-02T00:10:00Z");
const minutes = (d: Date, n: number): Date =>
  new Date(d.getTime() + n * 60_000);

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
afterEach(() => {
  vi.restoreAllMocks();
});

function harness(env: Record<string, string> = {}, at: Date = NOON) {
  let now = at;
  const app = createApp({ now: () => now, content: content() });
  const e = testEnv(kit.db, env);
  return {
    setNow: (d: Date) => {
      now = d;
    },
    call: (req: Request) => Promise.resolve(app.fetch(req, e)),
  };
}
type Harness = ReturnType<typeof harness>;

const get = (
  h: Harness,
  path: string,
  headers: Record<string, string> = {},
): Promise<Response> => h.call(new Request(`http://local${path}`, { headers }));
const stats = (h: Harness, dayId: string, n?: number, ip?: string) =>
  get(h, `/api/v1/stats/${dayId}`, {
    ...(n === undefined ? {} : { "x-hebbel-session": sessionId(n) }),
    ...(ip === undefined ? {} : { "cf-connecting-ip": ip }),
  });
const json = async (r: Response) => (await r.json()) as Record<string, unknown>;
const code = async (r: Response) =>
  ((await json(r)).error as { code: string }).code;

const AT = "2026-12-01T10:00:00.000Z";
const result = (tier: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    tier,
    matchedId: null,
    scoredBy: "exact",
    countKey: "a:x",
    ...extra,
  });

/** Finishes (or part-finishes) a day for session n, all prompts at the same tier. */
async function play(n: number, tier: TierId, day: Day = day1, count = 7) {
  const hash = await hashSession(
    BASE_ENV.SESSION_SALT_SEED,
    day.dayId,
    sessionId(n),
  );
  for (const p of day.prompts.slice(0, count)) {
    await closeLock(kit.db, p.id, hash, "scored", result(tier), AT);
  }
}

const capture = (): { lines: string[] } => {
  const lines: string[] = [];
  const push = (...args: unknown[]) => {
    lines.push(args.map((a) => String(a)).join(" "));
  };
  vi.spyOn(console, "log").mockImplementation(push);
  vi.spyOn(console, "error").mockImplementation(push);
  return { lines };
};

describe("GET stats, open day", () => {
  it("returns the open arm with numbers only and no mostCommon", async () => {
    await play(1, "frontier");
    await play(2, "emergent");
    await play(3, "hall");
    const h = harness();
    const res = await stats(h, DAY);
    expect(res.status).toBe(200);
    const body = await json(res);
    const parsed = StatsResponseSchema.parse(body);
    expect(parsed.dayClosed).toBe(false);
    expect("mostCommon" in body).toBe(false);
    expect(body).toEqual({
      dayClosed: false,
      dayId: DAY,
      players: 3,
      estimated: true,
      distribution: [
        { minPoints: 0, maxPoints: 99, count: 1 },
        { minPoints: 400, maxPoints: 499, count: 1 },
        { minPoints: 700, maxPoints: 700, count: 1 },
      ],
      percentile: null,
    });
  });

  it("works with no account and no session header", async () => {
    const res = await stats(harness(), DAY);
    expect(res.status).toBe(200);
    expect((await json(res)).percentile).toBeNull();
  });

  it("is never cacheable, because the percentile is per caller", async () => {
    const res = await stats(harness(), DAY, 1);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("cache-control")).not.toContain("public");
  });

  it("contains no answer text, display, alias or prompt text", async () => {
    const h = harness();
    // Seed answer counts that a leak would show: a listed answer and an unlisted canary.
    const prompt = day1.prompts[0];
    if (!prompt) throw new Error("fixture has no prompts");
    const listed = prompt.answers[0];
    if (!listed) throw new Error("fixture prompt has no answers");
    for (const [key, norm] of [
      [listedKey(listed.id), listed.display],
      [unlistedKey("canary-unlisted-zq81"), "canary-unlisted-zq81"],
    ] as const) {
      for (let i = 0; i < 5; i++) {
        await recordScored(kit.db, {
          promptId: prompt.id,
          countKey: key,
          shown: true,
          norm,
          result: "fine",
          sessionHash: `h${i}${key}`,
          at: AT,
        });
      }
    }
    await play(1, "fine");
    const text = JSON.stringify(await json(await stats(h, DAY, 1)));
    const strings = [
      "canary-unlisted-zq81",
      ...day1.prompts.flatMap((p) => [
        p.text,
        ...(p.explanation ? [p.explanation] : []),
        ...p.answers.flatMap((a) => [a.display, ...a.aliases]),
      ]),
      ...Object.values(TIERS).map((t) => t.name),
    ];
    // Short aliases ("C") would match key names by chance, so the substring check covers
    // strings of 5 or more characters and the structure check below covers the rest.
    for (const s of strings.filter((x) => x.length >= 5)) {
      expect(text).not.toContain(s);
    }
    const body = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      [
        "dayClosed",
        "dayId",
        "distribution",
        "estimated",
        "percentile",
        "players",
      ].sort(),
    );
    expect(body.dayId).toBe(DAY);
  });

  it("sets estimated false once players reach RARITY_MIN_SAMPLES", async () => {
    const h = harness({ RARITY_MIN_SAMPLES: "3" });
    await play(1, "fine");
    await play(2, "fine");
    expect((await json(await stats(h, DAY))).estimated).toBe(true);
    await play(3, "fine");
    const body = await json(await stats(h, DAY));
    expect(body.players).toBe(3);
    expect(body.estimated).toBe(false);
  });

  it("handles an empty day: no divide by zero, estimated, null percentile", async () => {
    const h = harness({ RARITY_MIN_SAMPLES: "0" });
    const res = await stats(h, DAY, 1);
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({
      dayClosed: false,
      dayId: DAY,
      players: 0,
      estimated: true,
      distribution: [],
      percentile: null,
    });
  });
});

describe("GET stats, percentile", () => {
  it("is the share of players the caller scored at or above", async () => {
    await play(1, "frontier");
    await play(2, "emergent");
    await play(3, "fine");
    await play(4, "hall");
    const h = harness();
    const pct = async (n: number) =>
      (await json(await stats(h, DAY, n))).percentile;
    expect(await pct(1)).toBe(100);
    expect(await pct(2)).toBe(75);
    expect(await pct(3)).toBe(50);
    expect(await pct(4)).toBe(25);
  });

  it("is null for a session that has not finished the day", async () => {
    await play(1, "frontier");
    await play(2, "fine", day1, 3);
    const h = harness();
    expect((await json(await stats(h, DAY, 2))).percentile).toBeNull();
  });

  it("is null for a session with no rows, and for no header", async () => {
    await play(1, "frontier");
    const h = harness();
    expect((await json(await stats(h, DAY, 9))).percentile).toBeNull();
    expect((await json(await stats(h, DAY))).percentile).toBeNull();
  });

  it("hashes with the day's id: a session that played another day has no rows here", async () => {
    await play(1, "frontier", day2);
    const h = harness();
    const body = await json(await stats(h, DAY, 1));
    expect(body.players).toBe(0);
    expect(body.percentile).toBeNull();
  });

  it("counts a timeout as a finished prompt with zero points", async () => {
    const hash = await hashSession(
      BASE_ENV.SESSION_SALT_SEED,
      DAY,
      sessionId(1),
    );
    for (const p of day1.prompts) {
      await closeLock(kit.db, p.id, hash, "timeout", null, AT);
    }
    await play(2, "fine");
    const h = harness();
    expect((await json(await stats(h, DAY, 1))).percentile).toBe(50);
  });

  it("leaves dev-stub results out of players and percentile", async () => {
    const hash = await hashSession(
      BASE_ENV.SESSION_SALT_SEED,
      DAY,
      sessionId(1),
    );
    for (const p of day1.prompts) {
      await closeLock(
        kit.db,
        p.id,
        hash,
        "scored",
        result("frontier", { devStub: true }),
        AT,
      );
    }
    const h = harness();
    const body = await json(await stats(h, DAY, 1));
    expect(body.players).toBe(0);
    expect(body.percentile).toBeNull();
  });

  it("skips corrupt stored result JSON instead of returning a 500", async () => {
    await play(1, "fine");
    const hash = await hashSession(
      BASE_ENV.SESSION_SALT_SEED,
      DAY,
      sessionId(2),
    );
    const prompt = day1.prompts[0];
    await kit.db
      .prepare(
        "INSERT INTO locks (prompt_id, session_hash, status, no_signal_count, result_json, created_at) VALUES (?, ?, 'scored', 0, ?, ?)",
      )
      .bind(prompt?.id, hash, "{corrupt", AT)
      .run();
    const h = harness();
    const res = await stats(h, DAY, 2);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.players).toBe(1);
    expect(body.percentile).toBeNull();
  });
});

describe("GET stats, closed day", () => {
  const justBefore = minutes(GRACE_END, -1);
  const justAfter = minutes(GRACE_END, 1);

  it("is open with no mostCommon one minute before the grace window ends", async () => {
    const h = harness({}, justBefore);
    const res = await stats(h, DAY);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.dayClosed).toBe(false);
    expect("mostCommon" in body).toBe(false);
  });

  it("is closed with mostCommon one minute after it ends", async () => {
    const h = harness({}, justAfter);
    const res = await stats(h, DAY);
    expect(res.status).toBe(200);
    const body = StatsResponseSchema.parse(await json(res));
    expect(body.dayClosed).toBe(true);
    if (!body.dayClosed) throw new Error("expected the closed arm");
    expect(Object.keys(body.mostCommon).sort()).toEqual(
      day1.prompts.map((p) => p.id).sort(),
    );
  });

  it("flips on the clock alone, never on a client parameter", async () => {
    const h = harness({}, justBefore);
    const res = await get(h, `/api/v1/stats/${DAY}?dayClosed=true&closed=1`, {
      "x-hebbel-closed": "true",
    });
    expect((await json(res)).dayClosed).toBe(false);
  });

  it("uses estimated shares below RARITY_MIN_SAMPLES, at most 3 per prompt", async () => {
    const h = harness({}, justAfter);
    const body = await json(await stats(h, DAY));
    const common = body.mostCommon as Record<
      string,
      { display: string; pct: number }[]
    >;
    for (const p of day1.prompts) {
      const expected = [...p.answers]
        .sort((a, b) => b.estShare - a.estShare || a.id.localeCompare(b.id))
        .slice(0, 3)
        .map((a) => a.display);
      expect(common[p.id]?.map((e) => e.display)).toEqual(expected);
      expect(common[p.id]?.length).toBeLessThanOrEqual(3);
    }
  });

  it("uses real shares above the floor: shown only, unlisted only from 3 sessions", async () => {
    const h = harness({ RARITY_MIN_SAMPLES: "5" }, justAfter);
    const prompt = day1.prompts[0];
    const listed = prompt?.answers[0];
    if (!prompt || !listed) throw new Error("fixture is missing data");
    const seed = async (
      key: string,
      norm: string,
      n: number,
      shown: boolean,
    ) => {
      for (let i = 0; i < n; i++) {
        await recordScored(kit.db, {
          promptId: prompt.id,
          countKey: key,
          shown,
          norm,
          result: "fine",
          sessionHash: `${key}-${i}`,
          at: AT,
        });
      }
    };
    await seed(listedKey(listed.id), listed.display, 4, true);
    await seed(unlistedKey("seen-three"), "seen-three", 3, true);
    await seed(unlistedKey("seen-two"), "seen-two", 2, true);
    await seed(unlistedKey("hidden-many"), "hidden-many", 9, false);
    const body = await json(await stats(h, DAY));
    const top = (
      body.mostCommon as Record<string, { display: string; pct: number }[]>
    )[prompt.id];
    expect(top).toEqual([
      { display: listed.display, pct: 22.2 },
      { display: "seen-three", pct: 16.7 },
    ]);
  });

  it("answers 404 day_not_open for a future day, and not_found for an unknown one", async () => {
    const h = harness();
    const future = await stats(h, NEXT);
    expect(future.status).toBe(404);
    expect(await code(future)).toBe("day_not_open");
    const unknown = await stats(h, "2025-01-01");
    expect(unknown.status).toBe(404);
    expect(await code(unknown)).toBe("not_found");
  });
});

describe("GET stats, errors and limits", () => {
  it("rejects a bad day id with 400 bad_request", async () => {
    const res = await get(harness(), "/api/v1/stats/today");
    expect(res.status).toBe(400);
    expect(await code(res)).toBe("bad_request");
  });

  it("rejects an invalid session header with 400 bad_request", async () => {
    const res = await get(harness(), `/api/v1/stats/${DAY}`, {
      "x-hebbel-session": "not-a-uuid",
    });
    expect(res.status).toBe(400);
    expect(await code(res)).toBe("bad_request");
  });

  it("rate limits per IP with 429 and Retry-After", async () => {
    const h = harness({ RATE_LIMIT_IP_PER_MIN: "2" });
    expect((await stats(h, DAY, 1, "198.51.100.7")).status).toBe(200);
    expect((await stats(h, DAY, 2, "198.51.100.7")).status).toBe(200);
    const limited = await stats(h, DAY, 3, "198.51.100.7");
    expect(limited.status).toBe(429);
    expect(await code(limited)).toBe("rate_limited");
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await stats(h, DAY, 4, "198.51.100.8")).status).toBe(200);
  });

  it("rate limits per session when the header is present", async () => {
    const h = harness({ RATE_LIMIT_SESSION_PER_MIN: "2" });
    expect((await stats(h, DAY, 1, "198.51.100.1")).status).toBe(200);
    expect((await stats(h, DAY, 1, "198.51.100.2")).status).toBe(200);
    const limited = await stats(h, DAY, 1, "198.51.100.3");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).not.toBeNull();
    expect((await stats(h, DAY, 2, "198.51.100.4")).status).toBe(200);
  });

  it("keeps stats limits apart from the answer limits, both ways", async () => {
    const h = harness({
      RATE_LIMIT_SESSION_PER_MIN: "2",
      RATE_LIMIT_IP_PER_MIN: "2",
      JUDGE_MODE: "dev-stub",
    });
    const sess = {
      "x-hebbel-session": sessionId(1),
      "cf-connecting-ip": "198.51.100.9",
    };
    const prompt = day1.prompts[0];
    const ask = () =>
      h.call(
        post(
          "/api/v1/answer",
          { dayId: DAY, promptId: prompt?.id, answer: "x", attempt: 1 },
          sess,
        ),
      );
    // Spend the whole stats budget; answers still pass.
    for (let i = 0; i < 3; i++) await stats(h, DAY, 1, "198.51.100.9");
    expect((await stats(h, DAY, 1, "198.51.100.9")).status).toBe(429);
    expect((await ask()).status).not.toBe(429);
    // And the other way round: two answer calls leave the stats budget alone.
    const h2 = harness({
      RATE_LIMIT_SESSION_PER_MIN: "2",
      RATE_LIMIT_IP_PER_MIN: "2",
      JUDGE_MODE: "dev-stub",
    });
    const ask2 = () =>
      h2.call(
        post(
          "/api/v1/answer",
          { dayId: DAY, promptId: prompt?.id, answer: "x", attempt: 1 },
          sess,
        ),
      );
    await ask2();
    await ask2();
    expect((await ask2()).status).toBe(429);
    expect((await stats(h2, DAY, 1, "198.51.100.9")).status).toBe(200);
  });

  it("returns 500 internal, not the unparsed object, when the payload fails the schema", async () => {
    const h = harness();
    const contracts = await import("@hebbel/contracts");
    vi.spyOn(contracts.StatsResponseSchema, "safeParse").mockReturnValue({
      success: false,
    } as never);
    const res = await stats(h, DAY, 1);
    expect(res.status).toBe(500);
    const body = await json(res);
    expect(body).toEqual({
      error: { code: "internal", message: "Something went wrong." },
    });
  });
});

describe("GET stats, request log", () => {
  it("writes a stats line with route, status, ms and dayId, and nothing identifying", async () => {
    const cap = capture();
    const SESSION = "dec0de81-dec0-4ec0-8ec0-dec0de81dec0";
    const IP = "198.51.100.81";
    const h = harness();
    await play(1, "fine");
    const res = await get(h, `/api/v1/stats/${DAY}`, {
      "x-hebbel-session": SESSION,
      "cf-connecting-ip": IP,
    });
    expect(res.status).toBe(200);
    const all = cap.lines.join("\n");
    expect(all).not.toContain(SESSION);
    expect(all).not.toContain(IP);
    expect(all).not.toContain(
      await hashSession(BASE_ENV.SESSION_SALT_SEED, DAY, SESSION),
    );
    const events = cap.lines.map(
      (l) => JSON.parse(l) as Record<string, unknown>,
    );
    const line = events.find((e) => e.event === "stats");
    expect(Object.keys(line ?? {}).sort()).toEqual(
      ["dayId", "event", "ms", "route", "status"].sort(),
    );
    expect(line).toMatchObject({
      route: "/api/v1/stats/:dayId",
      status: 200,
      dayId: DAY,
    });
    const request = events.find((e) => e.event === "request");
    expect(request?.route).toBe("/api/v1/stats/:dayId");
  });

  it("logs the pattern, never the raw path, for a bad day id", async () => {
    const cap = capture();
    await get(harness(), "/api/v1/stats/canary-zq81");
    expect(cap.lines.join("\n")).not.toContain("canary-zq81");
  });
});
