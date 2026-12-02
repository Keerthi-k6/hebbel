import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { BUNDLED_FIXTURES_B64 } from "./content/bundled.generated";
import { loadContent } from "./content/days";
import type { ApiEnv } from "./env";
import {
  createGate,
  createGatePacer,
  GATE_COOKIE,
  GATE_COOKIE_TTL_MS,
  GATE_CSP,
  GATE_CSS,
  GATE_PATH,
  GATE_STYLE_HASH,
  gateActive,
  gateCookieValue,
  gatePage,
  gateProblems,
  PASSPHRASE_FAIL_DELAY_MS,
  PASSPHRASE_MAX_FAILS,
  passphraseOk,
  timingSafeEqual,
  verifyGateCookie,
} from "./gate";
import { hashSession } from "./session";
import { openDb, type TestDb, testEnv } from "./testkit";

/**
 * P2-19: the passphrase gate. The passphrase below is a fixture, never a real secret.
 * The gate is off unless the raw env says production, so most tests build the production
 * shape; the off-in-dev and public-switch tests break one field at a time.
 */
const TEST_PASSPHRASE = "gate-test-passphrase-0123456789";

const NOW = Date.now();

let kit: TestDb;
beforeAll(async () => {
  kit = await openDb();
});
afterAll(async () => {
  await kit.dispose();
});

/** A production env that passes every guard, with the gate on. */
const prodEnv = (over: Record<string, string> = {}): ApiEnv =>
  testEnv(kit.db, {
    ENVIRONMENT: "production",
    SESSION_SALT_SEED: "f".repeat(64),
    JUDGE_CHAIN: "groq:openai/gpt-oss-20b",
    GROQ_API_KEY: "test-key-not-real",
    CONTENT_SOURCE: "bundled",
    ACCESS_PASSPHRASE: TEST_PASSPHRASE,
    ...over,
  });

const makeApp = () =>
  createApp({ content: loadContent([], BUNDLED_FIXTURES_B64) });

const get = (app: ReturnType<typeof createApp>, path: string, env: ApiEnv) =>
  app.fetch(new Request(`http://local${path}`), env);

const postPassphrase = (
  app: ReturnType<typeof createApp>,
  passphrase: string,
  env: ApiEnv,
) =>
  app.fetch(
    new Request(`http://local${GATE_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `passphrase=${encodeURIComponent(passphrase)}`,
    }),
    env,
  );

/** Signs in through the app and returns the set-cookie header. */
const signIn = async (
  app: ReturnType<typeof createApp>,
  env: ApiEnv,
): Promise<string> => {
  const res = await postPassphrase(app, TEST_PASSPHRASE, env);
  expect(res.status).toBe(303);
  const cookie = res.headers.get("set-cookie");
  expect(cookie).not.toBeNull();
  return cookie as string;
};

describe("gate config rules", () => {
  it("the gate is on only in production and only while the switch is not 0", () => {
    expect(gateActive({ ENVIRONMENT: "production" })).toBe(true);
    expect(gateActive({ ENVIRONMENT: "production", GATE_ENABLED: "1" })).toBe(
      true,
    );
    expect(gateActive({ ENVIRONMENT: "production", GATE_ENABLED: "0" })).toBe(
      false,
    );
    expect(gateActive({})).toBe(false);
    expect(gateActive({ ENVIRONMENT: "staging" })).toBe(false);
  });

  it("a missing or empty passphrase is a problem while the gate is on", () => {
    for (const pass of [undefined, ""]) {
      const problems = gateProblems({
        ENVIRONMENT: "production",
        ...(pass === undefined ? {} : { ACCESS_PASSPHRASE: pass }),
      });
      expect(problems).toEqual(["ACCESS_PASSPHRASE is missing or empty"]);
    }
    expect(
      gateProblems({
        ENVIRONMENT: "production",
        ACCESS_PASSPHRASE: TEST_PASSPHRASE,
      }),
    ).toEqual([]);
    expect(gateProblems({})).toEqual([]);
    expect(
      gateProblems({ ENVIRONMENT: "production", GATE_ENABLED: "0" }),
    ).toEqual([]);
  });

  it("problem texts name the field, never a value", () => {
    for (const problem of gateProblems({ ENVIRONMENT: "production" })) {
      expect(problem).toContain("ACCESS_PASSPHRASE");
      expect(problem).not.toContain(TEST_PASSPHRASE);
    }
  });
});

describe("timing-safe comparisons", () => {
  it("equal strings match; differences at either end do not", () => {
    const value = "a".repeat(64);
    expect(timingSafeEqual(value, value)).toBe(true);
    expect(timingSafeEqual(value, `b${value.slice(1)}`)).toBe(false);
    expect(timingSafeEqual(value, `${value.slice(0, -1)}b`)).toBe(false);
  });

  it("different lengths never match", () => {
    expect(timingSafeEqual("a".repeat(64), "a".repeat(63))).toBe(false);
    expect(timingSafeEqual("", "a")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });

  it("the passphrase check accepts only the right passphrase", async () => {
    const env = { ACCESS_PASSPHRASE: TEST_PASSPHRASE };
    expect(await passphraseOk(env, TEST_PASSPHRASE)).toBe(true);
    expect(await passphraseOk(env, `${TEST_PASSPHRASE}x`)).toBe(false);
    expect(await passphraseOk(env, TEST_PASSPHRASE.slice(1))).toBe(false);
    expect(await passphraseOk({}, TEST_PASSPHRASE)).toBe(false);
  });
});

describe("the gate cookie", () => {
  const env = { SESSION_SALT_SEED: "f".repeat(64) };

  it("a fresh cookie verifies; a tampered, expired or foreign one does not", async () => {
    const value = await gateCookieValue(env, NOW);
    expect(await verifyGateCookie(env, `${GATE_COOKIE}=${value}`, NOW)).toBe(
      true,
    );
    const tampered = `${value.slice(0, -1)}${value.endsWith("a") ? "b" : "a"}`;
    expect(await verifyGateCookie(env, `${GATE_COOKIE}=${tampered}`, NOW)).toBe(
      false,
    );
    const expired = await gateCookieValue(env, NOW - GATE_COOKIE_TTL_MS - 1);
    expect(await verifyGateCookie(env, `${GATE_COOKIE}=${expired}`, NOW)).toBe(
      false,
    );
    // A session hash shares the seed but not the purpose: it is not a gate cookie.
    const sessionHash = await hashSession(
      env.SESSION_SALT_SEED as string,
      "2026-12-01",
      "session",
    );
    expect(
      await verifyGateCookie(env, `${GATE_COOKIE}=${sessionHash}`, NOW),
    ).toBe(false);
    expect(await verifyGateCookie(env, null, NOW)).toBe(false);
    expect(await verifyGateCookie(env, "other=1; junk", NOW)).toBe(false);
    expect(await verifyGateCookie({}, `${GATE_COOKIE}=${value}`, NOW)).toBe(
      false,
    );
  });

  it("the cookie holds an expiry about thirty days out (an estimate)", async () => {
    const value = await gateCookieValue(env, NOW);
    const expiresAt = Number(value.split(".")[0]);
    expect(expiresAt).toBeGreaterThan(NOW + GATE_COOKIE_TTL_MS - 1000);
  });
});

describe("the pacer", () => {
  it("locks out after the attempt budget and releases when the lockout passes", () => {
    const pacer = createGatePacer(3, 60_000);
    pacer.fail(NOW);
    pacer.fail(NOW);
    expect(pacer.locked(NOW)).toBe(false);
    pacer.fail(NOW);
    expect(pacer.locked(NOW)).toBe(true);
    expect(pacer.locked(NOW + 59_999)).toBe(true);
    expect(pacer.locked(NOW + 60_000)).toBe(false);
  });

  it("a success resets the budget", () => {
    const pacer = createGatePacer(2, 60_000);
    pacer.fail(NOW);
    pacer.reset();
    pacer.fail(NOW);
    expect(pacer.locked(NOW)).toBe(false);
  });

  it("the shipped pacing constants are real delays (estimates, not zero)", () => {
    expect(PASSPHRASE_FAIL_DELAY_MS).toBeGreaterThanOrEqual(250);
    expect(PASSPHRASE_MAX_FAILS).toBeGreaterThanOrEqual(3);
  });
});

describe("the gate handler", () => {
  const gateEnv = {
    ENVIRONMENT: "production",
    SESSION_SALT_SEED: "f".repeat(64),
    ACCESS_PASSPHRASE: TEST_PASSPHRASE,
  };
  let current = NOW;
  const deps = { now: () => new Date(current), failDelayMs: 1 };
  const gate = () => createGate({ ...deps, maxFails: 3, lockoutMs: 60_000 });
  const gatePost = (passphrase: string) =>
    new Request(`https://site${GATE_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `passphrase=${encodeURIComponent(passphrase)}`,
    });

  it("a wrong passphrase fails closed with a generic message and never echoes the input", async () => {
    const handler = gate();
    const next = vi.fn();
    const res = await handler(gateEnv, gatePost("wrong-guess-12345"), next);
    expect(next).not.toHaveBeenCalled();
    expect(res?.status).toBe(403);
    const body = await res?.text();
    expect(body).toContain("not accepted");
    expect(body).not.toContain("wrong-guess-12345");
  });

  it("the right passphrase sets the signed cookie and redirects to the site", async () => {
    const handler = gate();
    const res = await handler(gateEnv, gatePost(TEST_PASSPHRASE), async () => {
      throw new Error("next must not run on a sign-in");
    });
    expect(res?.status).toBe(303);
    expect(res?.headers.get("location")).toBe("/");
    const cookie = res?.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${GATE_COOKIE}=`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain(
      `Max-Age=${Math.floor(GATE_COOKIE_TTL_MS / 1000)}`,
    );
    const value = cookie.split(`${GATE_COOKIE}=`)[1]?.split(";")[0] ?? "";
    expect(
      await verifyGateCookie(gateEnv, `${GATE_COOKIE}=${value}`, NOW),
    ).toBe(true);
  });

  it("after the attempt budget even the right passphrase is refused until the lockout passes", async () => {
    const handler = gate();
    for (let i = 0; i < 3; i++) {
      const res = await handler(
        gateEnv,
        gatePost("wrong-guess"),
        async () => {},
      );
      expect(res?.status).toBe(403);
    }
    const locked = await handler(
      gateEnv,
      gatePost(TEST_PASSPHRASE),
      async () => {},
    );
    expect(locked?.status).toBe(403);
    expect(await locked?.text()).toContain("Too many attempts");
    current = NOW + 60_000;
    const released = await handler(
      gateEnv,
      gatePost(TEST_PASSPHRASE),
      async () => {},
    );
    expect(released?.status).toBe(303);
  });

  it("a valid cookie passes through; a missing one gets the page", async () => {
    const handler = gate();
    const next = vi.fn(async () => {});
    const value = await gateCookieValue(gateEnv, NOW);
    const req = new Request("https://site/", {
      headers: { cookie: `${GATE_COOKIE}=${value}` },
    });
    await handler(gateEnv, req, next);
    expect(next).toHaveBeenCalledTimes(1);
    const refused = await handler(gateEnv, new Request("https://site/"), next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(refused?.status).toBe(403);
  });

  it("gate responses carry no-store, noindex and a script-free CSP", async () => {
    const handler = gate();
    const res = await handler(
      gateEnv,
      new Request("https://site/"),
      async () => {},
    );
    expect(res?.headers.get("cache-control")).toContain("no-store");
    expect(res?.headers.get("x-robots-tag")).toContain("noindex");
    expect(res?.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    const html = gatePage();
    expect(html).toContain('name="robots" content="noindex"');
    expect(html).toContain(`action="${GATE_PATH}"`);
    expect(html).not.toContain("<script");
  });

  it("a gated request logs exactly one request line with no secret in it", async () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...parts) => {
      logs.push(parts.map(String).join(" "));
    });
    const handler = gate();
    await handler(gateEnv, new Request("https://site/"), async () => {});
    await handler(gateEnv, gatePost("wrong-guess-xyz"), async () => {});
    const value = await gateCookieValue(gateEnv, NOW);
    const req = new Request("https://site/");
    req.headers.set("cookie", `${GATE_COOKIE}=${value}`);
    await handler(gateEnv, req, async () => {});
    spy.mockRestore();
    const gated = logs.filter((l) => l.includes('"status":403'));
    expect(gated).toHaveLength(2);
    for (const line of logs) {
      expect(line).not.toContain(TEST_PASSPHRASE);
      expect(line).not.toContain(value);
      expect(line).not.toContain("wrong-guess-xyz");
    }
  });
});

describe("the gate page look (B-25)", () => {
  const pages = [
    ["the first visit", gatePage()],
    ["a wrong passphrase", gatePage("That passphrase was not accepted.")],
  ] as const;

  it("has no external URL and no script tag, on every variant", () => {
    for (const [name, html] of pages) {
      expect(html, name).not.toMatch(/<script/i);
      expect(html, name).not.toMatch(/https?:|\/\/[a-z]/i);
      expect(html, name).not.toMatch(/<link|<img|@import|url\(|@font-face/i);
      expect(html, name).not.toMatch(/\son[a-z]+=/i);
      // The only absolute path in the page is the form post.
      expect(html.match(/(?:href|src|action)="[^"]*"/g), name).toEqual([
        `action="${GATE_PATH}"`,
      ]);
    }
  });

  it("is dark with the theme green, the system monospace stack and a hidden-from-search flag", () => {
    const html = gatePage();
    expect(GATE_CSS).toContain("#05080a");
    expect(GATE_CSS).toContain("#8df7af");
    expect(GATE_CSS).toContain("ui-monospace");
    expect(GATE_CSS).toContain("monospace");
    expect(html).toContain('name="robots" content="noindex"');
    expect(html).toContain("HEBBEL");
  });

  it("has a 16 px input, a 56 px primary button and a visible focus ring", () => {
    expect(GATE_CSS).toMatch(/input\{[^}]*font-size:16px/);
    expect(GATE_CSS).toMatch(/button\{[^}]*min-height:56px/);
    expect(GATE_CSS).toMatch(/focus-visible[^}]*outline:2px solid #3dff7a/);
  });

  it("shows a plain error line only after a wrong passphrase", () => {
    expect(pages[0][1]).not.toContain('role="alert"');
    expect(pages[1][1]).toContain('role="alert"');
    expect(pages[1][1]).toContain("not accepted");
  });

  it("the CSP allows the one style block by its hash and nothing inline otherwise", async () => {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(GATE_CSS),
    );
    const b64 = btoa(String.fromCharCode(...new Uint8Array(digest)));
    expect(GATE_STYLE_HASH).toBe(`sha256-${b64}`);
    expect(GATE_CSP).toContain(`style-src '${GATE_STYLE_HASH}'`);
    expect(GATE_CSP).toContain("default-src 'none'");
    expect(GATE_CSP).not.toContain("unsafe-inline");
    expect(GATE_CSP).not.toContain("script-src");
    expect(gatePage()).toContain(`<style>${GATE_CSS}</style>`);
  });

  it("a stale hash would be caught: edited CSS no longer matches (failure path)", async () => {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`${GATE_CSS} `),
    );
    const b64 = btoa(String.fromCharCode(...new Uint8Array(digest)));
    expect(GATE_STYLE_HASH).not.toBe(`sha256-${b64}`);
  });

  it("the 403 response still carries the same hardened headers", async () => {
    const handler = createGate({ now: () => new Date(NOW), failDelayMs: 1 });
    const res = await handler(
      {
        ENVIRONMENT: "production",
        SESSION_SALT_SEED: "f".repeat(64),
        ACCESS_PASSPHRASE: TEST_PASSPHRASE,
      },
      new Request("https://site/"),
      async () => {},
    );
    expect(res?.status).toBe(403);
    expect(res?.headers.get("cache-control")).toBe("no-store");
    expect(res?.headers.get("content-security-policy")).toBe(GATE_CSP);
    expect(res?.headers.get("x-robots-tag")).toBe("noindex");
    expect(res?.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res?.headers.get("set-cookie")).toBeNull();
  });
});

describe("the gate wired into the app", () => {
  it("without a cookie every path answers with the gate page, never the game or an API body", async () => {
    const app = makeApp();
    const env = prodEnv();
    for (const path of ["/", "/api/v1/health", "/api/v1/day/today"]) {
      const res = await get(app, path, env);
      expect(res.status).toBe(403);
      expect(res.headers.get("content-type")).toContain("text/html");
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(res.headers.get("x-robots-tag")).toContain("noindex");
      const body = await res.text();
      expect(body).toContain("passphrase");
      expect(body).not.toContain('"error"');
      expect(body).not.toContain('"prompts"');
    }
  });

  it("a signed-in request passes the gate and reaches the routes", async () => {
    const app = makeApp();
    const env = prodEnv();
    const cookie = await signIn(app, env);
    const res = await app.fetch(
      new Request("http://local/api/v1/health", {
        headers: { cookie: cookie.split(";")[0] ?? "" },
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  it("a bad or expired cookie is treated as absent", async () => {
    const app = makeApp();
    const env = prodEnv();
    const cookie = await signIn(app, env);
    const value = cookie.split(`${GATE_COOKIE}=`)[1]?.split(";")[0] ?? "";
    const tampered = `${value.slice(0, -1)}${value.endsWith("a") ? "b" : "a"}`;
    for (const bad of [tampered, "not-a-cookie"]) {
      const res = await app.fetch(
        new Request("http://local/api/v1/health", {
          headers: { cookie: `${GATE_COOKIE}=${bad}` },
        }),
        env,
      );
      expect(res.status).toBe(403);
    }
    const expired = await gateCookieValue(env, NOW - GATE_COOKIE_TTL_MS - 1);
    const res = await app.fetch(
      new Request("http://local/api/v1/health", {
        headers: { cookie: `${GATE_COOKIE}=${expired}` },
      }),
      env,
    );
    expect(res.status).toBe(403);
  });

  it("fail closed: with the gate on and the passphrase missing every route stays 500-closed", async () => {
    const app = makeApp();
    const env = prodEnv({ ACCESS_PASSPHRASE: "" });
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...parts) => {
      errors.push(parts.map(String).join(" "));
    });
    for (const path of ["/", "/api/v1/health"]) {
      const res = await get(app, path, env);
      expect(res.status).toBe(500);
      expect(await res.json()).toMatchObject({
        error: { code: "internal", message: "The service is not configured." },
      });
    }
    spy.mockRestore();
    expect(errors.join("\n")).toContain("ACCESS_PASSPHRASE");
    expect(errors.join("\n")).not.toContain(TEST_PASSPHRASE);
  });

  it("the gate is off in local dev: no ENVIRONMENT, no gate", async () => {
    const app = makeApp();
    const env = testEnv(kit.db, { ACCESS_PASSPHRASE: TEST_PASSPHRASE });
    const res = await get(app, "/api/v1/health", env);
    expect(res.status).toBe(200);
  });

  it("the public switch turns the gate off in production without a code change", async () => {
    const app = makeApp();
    const off = prodEnv({ GATE_ENABLED: "0", ACCESS_PASSPHRASE: "" });
    const res = await get(app, "/api/v1/health", off);
    expect(res.status).toBe(200);
    const on = prodEnv({ GATE_ENABLED: "1" });
    const gated = await get(app, "/api/v1/health", on);
    expect(gated.status).toBe(403);
  });
});
