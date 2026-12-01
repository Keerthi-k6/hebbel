import { describe, expect, it } from "vitest";
import { parseSmokeArgs, runSmoke, type SmokeOptions } from "./smoke.ts";

const TODAY = "2026-12-01";
const todayUtc = (): string => TODAY;
const ORIGIN = "https://hebbel.example.com";
const CANARY = "canary-cookie-0123456789abcdef";

const HEALTH = {
  ok: true,
  contentVersion: "c1",
  judge: [{ provider: "groq", healthy: true }],
};

function dayBody(dayId = TODAY, extra: Record<string, unknown> = {}) {
  return {
    dayId,
    number: 1,
    prompts: Array.from({ length: 7 }, (_, i) => ({
      id: `p${i + 1}`,
      position: i + 1,
      text: `prompt ${i + 1}`,
      category: "ai",
    })),
    timerSeconds: 90,
    contentVersion: "c1",
    ...extra,
  };
}

const HOME_HEADERS: Record<string, string> = {
  "cache-control": "no-store",
  "content-security-policy": "default-src 'self'; connect-src 'self'",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "x-content-type-options": "nosniff",
};

interface Seen {
  path: string;
  method: string;
  cookie: string | undefined;
  session: string | undefined;
  body: string | undefined;
}

interface FakeSite {
  health?: unknown;
  day?: unknown;
  homeHeaders?: Record<string, string>;
  homeBody?: string;
  robots?: string;
  answer?: unknown;
  timeout?: unknown;
}

/** A fetch with no network. Records every request so tests can assert headers. */
function fakeSite(site: FakeSite = {}, status = 200) {
  const seen: Seen[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    seen.push({
      path: url.pathname,
      method: init?.method ?? "GET",
      cookie: headers.get("cookie") ?? undefined,
      session: headers.get("x-hebbel-session") ?? undefined,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    const json = (body: unknown): Response =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    switch (url.pathname) {
      case "/api/v1/health":
        return json(site.health ?? HEALTH);
      case "/api/v1/day/today":
        return json(site.day ?? dayBody());
      case "/":
        return new Response(site.homeBody ?? "<html></html>", {
          status,
          headers: {
            "content-type": "text/html; charset=utf-8",
            ...(site.homeHeaders ?? HOME_HEADERS),
          },
        });
      case "/robots.txt":
        return new Response(site.robots ?? "User-agent: *\nDisallow: /\n", {
          status,
          headers: { "content-type": "text/plain" },
        });
      case "/api/v1/answer":
        return json(
          site.answer ?? {
            kind: "no_signal",
            attemptsLeft: 2,
            reason: "unrecognised",
          },
        );
      case "/api/v1/timeout":
        return json(
          site.timeout ?? {
            kind: "signal_lost",
            rarity: { estimated: true, sharePct: null, top: [] },
          },
        );
      default:
        throw new Error(`unexpected path ${url.pathname}`);
    }
  };
  return { fetchFn, seen };
}

const baseOpts = (over: Partial<SmokeOptions> = {}): SmokeOptions => {
  const { fetchFn } = fakeSite();
  return {
    origin: ORIGIN,
    mode: "private",
    play: false,
    cookie: CANARY,
    fetchFn,
    todayUtc,
    ...over,
  };
};

const joined = async (opts: SmokeOptions): Promise<string> =>
  (await runSmoke(opts)).lines.join("\n");

describe("parseSmokeArgs", () => {
  it("defaults to private mode and reads the url", () => {
    expect(parseSmokeArgs(["--url", "https://x.example.com"])).toEqual({
      origin: "https://x.example.com",
      mode: "private",
      play: false,
      allowLocal: false,
    });
  });

  it("accepts each mode and --play", () => {
    expect(
      parseSmokeArgs(["--url", "https://x.com", "--expect-gated"]).mode,
    ).toBe("gated");
    expect(parseSmokeArgs(["--url", "https://x.com", "--play"]).play).toBe(
      true,
    );
  });

  it("refuses two modes, an unknown flag and a missing url", () => {
    expect(() =>
      parseSmokeArgs([
        "--url",
        "https://x.com",
        "--expect-public",
        "--expect-gated",
      ]),
    ).toThrow(/only one/i);
    expect(() => parseSmokeArgs(["--url", "https://x.com", "--nope"])).toThrow(
      /unknown argument/i,
    );
    expect(() => parseSmokeArgs([])).toThrow(/--url is required/);
  });

  it("refuses non-https urls unless --allow-local with a loopback host", () => {
    expect(() => parseSmokeArgs(["--url", "http://x.com"])).toThrow(/https/);
    expect(() => parseSmokeArgs(["--url", "http://localhost:8787"])).toThrow(
      /https/,
    );
    expect(() =>
      parseSmokeArgs(["--url", "http://localhost:8787", "--allow-local"]),
    ).not.toThrow();
    expect(() =>
      parseSmokeArgs(["--url", "http://127.0.0.1:8787", "--allow-local"]),
    ).not.toThrow();
    expect(() =>
      parseSmokeArgs(["--url", "http://evil.example.com", "--allow-local"]),
    ).toThrow(/https/);
    expect(() => parseSmokeArgs(["--url", "ftp://x.com"])).toThrow(/https/);
  });

  it("refuses a url with a path and --play outside private mode", () => {
    expect(() => parseSmokeArgs(["--url", "https://x.com/day"])).toThrow(
      /origin only/,
    );
    expect(() =>
      parseSmokeArgs(["--url", "https://x.com", "--expect-gated", "--play"]),
    ).toThrow(/--play needs --expect-private/);
  });
});

describe("runSmoke: private", () => {
  it("passes a good private run and sends the cookie", async () => {
    const { fetchFn, seen } = fakeSite();
    const result = await runSmoke(baseOpts({ fetchFn }));
    expect(result.ok).toBe(true);
    expect(result.failed).toBe(0);
    expect(result.lines).toEqual([
      "pass health",
      "pass day",
      "pass cors",
      "pass home",
      "pass robots",
      "pass stub-home",
      "pass stub-health",
    ]);
    for (const request of seen) {
      expect(request.cookie).toBe(`hebbel_gate=${CANARY}`);
    }
  });

  it("fails when the fixture judge is listed", async () => {
    const { fetchFn } = fakeSite({
      health: {
        ...HEALTH,
        judge: [
          { provider: "groq", healthy: true },
          { provider: "fixture", healthy: true },
        ],
      },
    });
    expect(await joined(baseOpts({ fetchFn }))).toContain(
      "FAIL health: the fixture judge is listed",
    );
  });

  it("fails on a day body with an answers key", async () => {
    const { fetchFn } = fakeSite({ day: dayBody(TODAY, { answers: [] }) });
    expect(await joined(baseOpts({ fetchFn }))).toContain(
      "FAIL day: the day body contains a forbidden key",
    );
  });

  it("fails on a wrong day date", async () => {
    const { fetchFn } = fakeSite({ day: dayBody("2020-01-01") });
    expect(await joined(baseOpts({ fetchFn }))).toContain(
      "FAIL day: dayId is not today's UTC date",
    );
  });

  it("fails on a missing CSP and on a missing noindex", async () => {
    const noCsp = fakeSite({
      homeHeaders: {
        "x-robots-tag": "noindex",
        "x-content-type-options": "nosniff",
      },
    });
    expect(await joined(baseOpts({ fetchFn: noCsp.fetchFn }))).toContain(
      "FAIL home: the content-security-policy header is missing",
    );
    const noNoindex = fakeSite({
      homeHeaders: {
        "content-security-policy": "connect-src 'self'",
        "x-content-type-options": "nosniff",
      },
    });
    expect(await joined(baseOpts({ fetchFn: noNoindex.fetchFn }))).toContain(
      "FAIL home: x-robots-tag has no noindex",
    );
  });

  it("fails without the cookie variable and runs no checks", async () => {
    const { fetchFn, seen } = fakeSite();
    const result = await runSmoke(baseOpts({ fetchFn, cookie: undefined }));
    expect(result.ok).toBe(false);
    expect(result.lines).toEqual([
      "FAIL cookie: HEBBEL_SMOKE_COOKIE is not set; --expect-private needs the gate cookie (the value of hebbel_gate after signing in).",
    ]);
    // Only the reachability probe ran, and it sent no cookie.
    expect(seen).toHaveLength(1);
    expect(seen[0]?.path).toBe("/api/v1/health");
    expect(seen[0]?.cookie).toBeUndefined();
  });

  it("reports a connection failure as one clear line", async () => {
    const failing: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };
    const result = await runSmoke(baseOpts({ fetchFn: failing }));
    expect(result.ok).toBe(false);
    expect(result.lines).toEqual([
      `FAIL connect: cannot reach ${ORIGIN} (connection failed)`,
    ]);
  });
});

describe("runSmoke: gated", () => {
  it("passes when everything redirects to the site's own gate page", async () => {
    const { fetchFn, seen } = fakeSite();
    const gated: typeof fetch = async (input, init) => {
      await fetchFn(input, init);
      return new Response(null, {
        status: 302,
        headers: { location: `${ORIGIN}/gate` },
      });
    };
    const result = await runSmoke(baseOpts({ fetchFn: gated, mode: "gated" }));
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([
      "pass gate-home",
      "pass gate-health",
      "pass gate-day",
    ]);
    for (const request of seen) expect(request.cookie).toBeUndefined();
  });

  it("passes on 401 and 403", async () => {
    for (const status of [401, 403]) {
      const { fetchFn } = fakeSite({}, status);
      const result = await runSmoke(
        baseOpts({ fetchFn, mode: "gated", cookie: undefined }),
      );
      expect(result.ok).toBe(true);
    }
  });

  it("fails when the gate page is missing noindex or no-store", async () => {
    const noNoindex = fakeSite(
      {
        homeHeaders: {
          "cache-control": "no-store",
          "content-security-policy": "default-src 'self'",
          "x-content-type-options": "nosniff",
        },
      },
      403,
    );
    expect(
      (await runSmoke(baseOpts({ fetchFn: noNoindex.fetchFn, mode: "gated" })))
        .lines[0],
    ).toBe("FAIL gate-home: the gate page has no x-robots-tag noindex");
    const noStore = fakeSite(
      {
        homeHeaders: {
          "content-security-policy": "default-src 'self'",
          "x-robots-tag": "noindex",
          "x-content-type-options": "nosniff",
        },
      },
      403,
    );
    expect(
      (await runSmoke(baseOpts({ fetchFn: noStore.fetchFn, mode: "gated" })))
        .lines[0],
    ).toBe("FAIL gate-home: the gate page has no cache-control no-store");
  });

  it("fails when the gate lets a 200 through", async () => {
    const { fetchFn } = fakeSite();
    const result = await runSmoke(
      baseOpts({ fetchFn, mode: "gated", cookie: undefined }),
    );
    expect(result.ok).toBe(false);
    expect(result.lines.filter((l) => l.startsWith("FAIL gate-"))).toHaveLength(
      3,
    );
    expect(result.lines[0]).toBe(
      "FAIL gate-home: status 200, expected the gate to refuse",
    );
  });

  it("fails a redirect to a foreign host", async () => {
    const { fetchFn } = fakeSite();
    const redirect: typeof fetch = async (input, init) => {
      await fetchFn(input, init);
      return new Response(null, {
        status: 302,
        headers: { location: "https://evil.example.com/login" },
      });
    };
    expect(
      (await runSmoke(baseOpts({ fetchFn: redirect, mode: "gated" }))).lines[0],
    ).toBe(
      "FAIL gate-home: the redirect leaves the site, which no gate should do",
    );
  });
});

describe("runSmoke: public", () => {
  it("flips the robots checks and sends no cookie", async () => {
    const { fetchFn, seen } = fakeSite({
      homeHeaders: {
        "content-security-policy": "connect-src 'self'",
        "x-content-type-options": "nosniff",
      },
      robots: "User-agent: *\nAllow: /\n",
    });
    const result = await runSmoke(
      baseOpts({ fetchFn, mode: "public", cookie: CANARY }),
    );
    expect(result.ok).toBe(true);
    expect(result.lines).toContain("pass home");
    expect(result.lines).toContain("pass robots");
    for (const request of seen) expect(request.cookie).toBeUndefined();
  });

  it("fails when the site is still noindex", async () => {
    const { fetchFn } = fakeSite({
      robots: "User-agent: *\nAllow: /\n",
    });
    expect(await joined(baseOpts({ fetchFn, mode: "public" }))).toContain(
      "FAIL home: x-robots-tag still has noindex",
    );
  });
});

describe("runSmoke: --play", () => {
  const playOpts = (over: Partial<SmokeOptions> & { site?: FakeSite } = {}) => {
    const { fetchFn, seen } = fakeSite(over.site ?? {});
    return {
      opts: baseOpts({ fetchFn, play: true, ...over }),
      seen,
    };
  };

  it("warns, sends a uuid session and passes on no_signal and signal_lost", async () => {
    const warnings: string[] = [];
    const { opts, seen } = playOpts({ warn: (m) => warnings.push(m) });
    const result = await runSmoke(opts);
    expect(result.ok).toBe(true);
    expect(result.lines).toContain("pass play-answer");
    expect(result.lines).toContain("pass play-timeout");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/judge call/);
    const answer = seen.find((r) => r.path === "/api/v1/answer");
    expect(answer?.method).toBe("POST");
    expect(answer?.session).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(JSON.parse(answer?.body ?? "{}")).toEqual({
      dayId: TODAY,
      promptId: "p1",
      answer: "zzqx smoke",
      attempt: 1,
    });
    const timeout = seen.find((r) => r.path === "/api/v1/timeout");
    expect(JSON.parse(timeout?.body ?? "{}")).toEqual({
      dayId: TODAY,
      promptId: "p2",
    });
  });

  it("fails when the nonsense answer is scored at a real tier", async () => {
    const { opts } = playOpts({
      site: {
        answer: {
          kind: "scored",
          tier: "fine",
          points: 3,
          weight: 1,
          lossFactor: 0.6,
          display: null,
          rarity: { estimated: true, sharePct: 1, top: [] },
          scoredBy: "judge",
          contentVersion: "c1",
        },
      },
    });
    expect(await joined(opts)).toContain(
      "FAIL play-answer: the nonsense answer was scored instead of refused",
    );
  });

  it("fails when the answer body carries the dev stub note", async () => {
    const { opts } = playOpts({
      site: {
        answer: {
          kind: "no_signal",
          attemptsLeft: 2,
          reason: "unrecognised",
          suggestion: "Dev stub",
        },
      },
    });
    expect(await joined(opts)).toContain(
      "FAIL play-answer: the answer body contains a dev stub marker",
    );
  });
});

describe("runSmoke: cookie hygiene", () => {
  it("never prints the cookie, not even in failure output", async () => {
    const leaky = fakeSite({
      health: { ...HEALTH, ok: false, note: `leak ${CANARY}` },
      day: { ...dayBody(), prompts: `leak ${CANARY}` },
      homeBody: `<html>${CANARY}</html>`,
      answer: { kind: "no_signal", attemptsLeft: 2, reason: `x ${CANARY}` },
    });
    const failing: typeof fetch = async () => {
      throw new Error(`boom ${CANARY}`);
    };
    const outputs: string[] = [];
    for (const opts of [
      baseOpts({ fetchFn: leaky.fetchFn }),
      baseOpts({ fetchFn: leaky.fetchFn, play: true }),
      baseOpts({ fetchFn: failing }),
      baseOpts({ fetchFn: failing, mode: "gated" as const }),
    ]) {
      const result = await runSmoke(opts);
      outputs.push(result.lines.join("\n"));
    }
    for (const out of outputs) expect(out).not.toContain(CANARY);
    expect(outputs[2]).toContain("FAIL connect:");
  });
});
