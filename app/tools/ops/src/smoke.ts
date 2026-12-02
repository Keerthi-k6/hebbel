/**
 * Smoke test for the deployed site (P2-06, go-live runbook sections 8 and 13).
 * The owner runs it from their terminal against the private URL:
 *
 *   npm run smoke -- --url <https-origin> [--expect-private | --expect-public | --expect-gated] [--play]
 *
 * It checks the passphrase gate, the stub-off conditions, today's day, the security
 * headers and robots, and only on --play one real answer and one timeout. It
 * uses only Node's built-in fetch, prints one line per check, and never prints
 * a cookie, a session id or a response body.
 *
 * The gate cookie comes only from the environment variable HEBBEL_SMOKE_COOKIE
 * (the value of the hebbel_gate cookie after signing in). It is never an
 * argument, never printed, and every output line is scrubbed of it before it
 * leaves the process.
 *
 * The contracts package uses extensionless relative imports, which plain node
 * cannot resolve, so the schemas are loaded through a dynamic import behind a
 * small resolve hook (the same retry the content tool's loader.mjs does). The
 * hook only retries a failed relative specifier with .ts or /index.ts.
 */
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { OpsError } from "./lib.ts";

type Contracts = typeof import("@hebbel/contracts");

let hookSet = false;

function ensureResolveHook(): void {
  if (hookSet) return;
  hookSet = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        if (!/^\.{1,2}\//.test(specifier) || /\.[cm]?[jt]s$/.test(specifier))
          throw error;
        for (const suffix of [".ts", "/index.ts"]) {
          try {
            return nextResolve(specifier + suffix, context);
          } catch {
            // try the next candidate
          }
        }
        throw error;
      }
    },
  });
}

let contracts: Promise<Contracts> | undefined;

function loadContracts(): Promise<Contracts> {
  if (!contracts) {
    ensureResolveHook();
    contracts = import("@hebbel/contracts");
  }
  return contracts;
}

export type SmokeMode = "private" | "public" | "gated";

export interface SmokeArgs {
  origin: string;
  mode: SmokeMode;
  play: boolean;
  allowLocal: boolean;
}

export interface SmokeOptions {
  origin: string;
  mode: SmokeMode;
  play: boolean;
  /** The value of the hebbel_gate cookie, from HEBBEL_SMOKE_COOKIE only. */
  cookie: string | undefined;
  fetchFn?: typeof fetch;
  todayUtc?: () => string;
  uuid?: () => string;
  warn?: (message: string) => void;
}

export interface SmokeResult {
  /** One line per check: `pass <name>` or `FAIL <name>: <reason>`. */
  lines: string[];
  passed: number;
  failed: number;
  ok: boolean;
}

const USAGE =
  "usage: npm run smoke -- --url <https-origin> [--expect-private| --expect-public| --expect-gated] [--play] [--allow-local]";

/** Parses and validates the CLI arguments. Throws OpsError on bad input. */
export function parseSmokeArgs(argv: readonly string[]): SmokeArgs {
  let rawUrl: string | undefined;
  let mode: SmokeMode | undefined;
  let play = false;
  let allowLocal = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--url": {
        rawUrl = argv[i + 1];
        i++;
        if (!rawUrl) throw new OpsError(`--url needs a value. ${USAGE}`);
        break;
      }
      case "--expect-private":
      case "--expect-public":
      case "--expect-gated": {
        if (mode)
          throw new OpsError(
            "Give only one of --expect-private, --expect-public and --expect-gated.",
          );
        mode = arg.slice("--expect-".length) as SmokeMode;
        break;
      }
      case "--play":
        play = true;
        break;
      case "--allow-local":
        allowLocal = true;
        break;
      default:
        throw new OpsError(`Unknown argument "${arg}". ${USAGE}`);
    }
  }
  if (!rawUrl) throw new OpsError(`--url is required. ${USAGE}`);
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new OpsError(`--url "${rawUrl}" is not a URL.`);
  }
  if (url.protocol === "http:") {
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (!allowLocal || !local)
      throw new OpsError(
        "Only https:// URLs are allowed; http://localhost and http://127.0.0.1 need --allow-local.",
      );
  } else if (url.protocol !== "https:") {
    throw new OpsError(
      "Only https:// URLs are allowed; http://localhost and http://127.0.0.1 need --allow-local.",
    );
  }
  if ((url.pathname !== "" && url.pathname !== "/") || url.search || url.hash)
    throw new OpsError("Pass the origin only, with no path, query or hash.");
  if (play && mode !== undefined && mode !== "private")
    throw new OpsError("--play needs --expect-private: it answers a prompt.");
  return { origin: url.origin, mode: mode ?? "private", play, allowLocal };
}

/** A fetch that could not reach the origin at all. Aborts the whole run. */
class SmokeConnectionError extends Error {
  origin: string;
  constructor(origin: string) {
    super(`cannot reach ${origin}`);
    this.name = "SmokeConnectionError";
    this.origin = origin;
  }
}

/** Keys that must never appear anywhere in a public day body. */
const FORBIDDEN_KEYS = new Set([
  "answers",
  "accepted",
  "aliases",
  "tier",
  "sources",
]);

const STUB_MARKERS = ["Dev stub", "Fixture explanation", "dev-stub"];

const PLAY_ANSWER = "zzqx smoke";

const todayUtc = (): string => new Date().toISOString().slice(0, 10);

function hasForbiddenKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasForbiddenKey);
  if (value !== null && typeof value === "object") {
    return Object.entries(value).some(
      ([key, child]) => FORBIDDEN_KEYS.has(key) || hasForbiddenKey(child),
    );
  }
  return false;
}

function isSameHost(location: string, origin: string): boolean {
  try {
    return new URL(location).hostname === new URL(origin).hostname;
  } catch {
    return false;
  }
}

/** Collects one line per check and scrubs the cookie from every line. */
class Recorder {
  readonly lines: string[] = [];
  passed = 0;
  failed = 0;
  private readonly redact: (line: string) => string;

  constructor(redact: (line: string) => string) {
    this.redact = redact;
  }

  pass(name: string): void {
    this.passed++;
    this.lines.push(this.redact(`pass ${name}`));
  }

  fail(name: string, reason: string): void {
    this.failed++;
    this.lines.push(this.redact(`FAIL ${name}: ${reason}`));
  }

  /**
   * Runs one check. The check returns a failure reason or undefined for a pass.
   * Unexpected errors become a reason with no detail: error text can carry a
   * response body or a cookie.
   */
  async check(
    name: string,
    run: () => Promise<string | undefined>,
  ): Promise<void> {
    let reason: string | undefined;
    try {
      reason = await run();
    } catch (error) {
      if (error instanceof SmokeConnectionError) throw error;
      reason = "the check threw an error (details suppressed)";
    }
    if (reason) this.fail(name, reason);
    else this.pass(name);
  }

  result(): SmokeResult {
    return {
      lines: this.lines,
      passed: this.passed,
      failed: this.failed,
      ok: this.failed === 0,
    };
  }
}

async function fetchOrThrow(
  fetchFn: typeof fetch,
  origin: string,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await fetchFn(`${origin}${path}`, init);
  } catch {
    throw new SmokeConnectionError(origin);
  }
}

function parseJson(text: string): { ok: true; body: unknown } | { ok: false } {
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** The gated checks: the page and the API refuse without a cookie. */
async function runGatedChecks(
  rec: Recorder,
  get: (path: string, init?: RequestInit) => Promise<Response>,
  origin: string,
): Promise<void> {
  const gated: ReadonlyArray<readonly [string, string]> = [
    ["gate-home", "/"],
    ["gate-health", "/api/v1/health"],
    ["gate-day", "/api/v1/day/today"],
  ];
  for (const [name, path] of gated) {
    await rec.check(name, async () => {
      const res = await get(path, { redirect: "manual" });
      if (res.status === 401 || res.status === 403) {
        // The gate page itself (the home check) must carry noindex and no-store,
        // so the private gate never becomes an indexable, cached page.
        if (name !== "gate-home") return undefined;
        const cache = res.headers.get("cache-control") ?? "";
        if (!cache.includes("no-store"))
          return "the gate page has no cache-control no-store";
        const robots = res.headers.get("x-robots-tag") ?? "";
        if (!robots.includes("noindex"))
          return "the gate page has no x-robots-tag noindex";
        return undefined;
      }
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (location === null) return "a redirect with no location header";
        if (!isSameHost(location, origin))
          return "the redirect leaves the site, which no gate should do";
        return undefined;
      }
      return `status ${res.status}, expected the gate to refuse`;
    });
  }
}

/** The checks for an open site: private (--expect-private) or public. */
async function runOpenChecks(
  rec: Recorder,
  get: (path: string, init?: RequestInit) => Promise<Response>,
  opts: SmokeOptions,
): Promise<void> {
  const { HealthResponseSchema, GetDayResponseSchema } = await loadContracts();
  const today = (opts.todayUtc ?? todayUtc)();
  const privateMode = opts.mode === "private";

  let healthText: string | undefined;
  await rec.check("health", async () => {
    const res = await get("/api/v1/health");
    if (res.status !== 200) return `status ${res.status}, expected 200`;
    healthText = await res.text();
    const parsedJson = parseJson(healthText);
    if (!parsedJson.ok) return "the health body is not JSON";
    const parsed = HealthResponseSchema.safeParse(parsedJson.body);
    if (!parsed.success) return "the health body fails the contract schema";
    if (!parsed.data.ok) return "ok is false";
    if (parsed.data.contentVersion === "none")
      return "no content is bundled (contentVersion is none)";
    const providers = parsed.data.judge.map((j) => j.provider);
    if (!providers.includes("groq"))
      return "the judge list does not include groq";
    if (providers.includes("fixture")) return "the fixture judge is listed";
    return undefined;
  });

  let dayRes: Response | undefined;
  let day: import("@hebbel/contracts").GetDayResponse | undefined;
  await rec.check("day", async () => {
    const res = await get("/api/v1/day/today");
    dayRes = res;
    if (res.status !== 200) return `status ${res.status}, expected 200`;
    const raw = await res.text();
    const parsedJson = parseJson(raw);
    if (!parsedJson.ok) return "the day body is not JSON";
    if (hasForbiddenKey(parsedJson.body))
      return "the day body contains a forbidden key (answers, accepted, aliases, tier or sources)";
    const parsed = GetDayResponseSchema.safeParse(parsedJson.body);
    if (!parsed.success) return "the day body fails the contract schema";
    if (parsed.data.dayId !== today) return "dayId is not today's UTC date";
    if (parsed.data.prompts.length !== 7)
      return "the day does not have seven prompts";
    day = parsed.data;
    return undefined;
  });

  await rec.check("cors", async () => {
    if (!dayRes) return "the day response is missing";
    if (dayRes.headers.get("access-control-allow-origin") !== null)
      return "the day response has an access-control-allow-origin header";
    return undefined;
  });

  let homeRaw: string | undefined;
  await rec.check("home", async () => {
    const res = await get("/");
    if (res.status !== 200) return `status ${res.status}, expected 200`;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html")) return "the home page is not HTML";
    const csp = res.headers.get("content-security-policy");
    if (csp === null) return "the content-security-policy header is missing";
    if (!/connect-src\s+'self'/.test(csp)) return "connect-src is not 'self'";
    const robots = res.headers.get("x-robots-tag") ?? "";
    if (privateMode) {
      if (!robots.includes("noindex")) return "x-robots-tag has no noindex";
    } else if (robots.includes("noindex")) {
      return "x-robots-tag still has noindex";
    }
    const nosniff = res.headers.get("x-content-type-options");
    if (nosniff?.toLowerCase() !== "nosniff")
      return "x-content-type-options is not nosniff";
    homeRaw = await res.text();
    return undefined;
  });

  await rec.check("robots", async () => {
    const res = await get("/robots.txt");
    if (res.status !== 200) return `status ${res.status}, expected 200`;
    const text = await res.text();
    const want = privateMode ? "Disallow: /" : "Allow: /";
    if (!text.includes(want)) return `robots.txt does not contain ${want}`;
    return undefined;
  });

  await rec.check("stub-home", async () => {
    const raw = homeRaw;
    if (raw === undefined) return "the home body is missing";
    return STUB_MARKERS.some((m) => raw.includes(m))
      ? "the home page contains a dev stub marker"
      : undefined;
  });

  await rec.check("stub-health", async () => {
    const raw = healthText;
    if (raw === undefined) return "the health body is missing";
    return STUB_MARKERS.some((m) => raw.includes(m))
      ? "the health body contains a dev stub marker"
      : undefined;
  });

  if (opts.play) await runPlayChecks(rec, get, opts, day);
}

/** --play: one real answer and one timeout with a throwaway session. */
async function runPlayChecks(
  rec: Recorder,
  get: (path: string, init?: RequestInit) => Promise<Response>,
  opts: SmokeOptions,
  day: import("@hebbel/contracts").GetDayResponse | undefined,
): Promise<void> {
  const { AnswerResponseSchema, TimeoutResponseSchema } = await loadContracts();
  const warn = opts.warn ?? ((message: string) => console.error(message));
  warn(
    "warning: --play sends one answer and one timeout with a throwaway session; it spends one judge call and writes test rows.",
  );
  const sessionId = (opts.uuid ?? randomUUID)();
  const post = (body: unknown): RequestInit => ({
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hebbel-session": sessionId,
    },
    body: JSON.stringify(body),
  });
  const answerPromptId = day?.prompts[0]?.id;
  const timeoutPromptId = day?.prompts[1]?.id;

  await rec.check("play-answer", async () => {
    if (!day || !answerPromptId)
      return "no day response to take a prompt id from";
    const res = await get(
      "/api/v1/answer",
      post({
        dayId: day.dayId,
        promptId: answerPromptId,
        answer: PLAY_ANSWER,
        attempt: 1,
      }),
    );
    if (res.status !== 200) return `status ${res.status}, expected 200`;
    const raw = await res.text();
    const parsedJson = parseJson(raw);
    if (!parsedJson.ok) return "the answer body is not JSON";
    const parsed = AnswerResponseSchema.safeParse(parsedJson.body);
    if (!parsed.success) return "the answer body fails the contract schema";
    if (parsed.data.kind === "scored" && parsed.data.tier !== "hall")
      return "the nonsense answer was scored instead of refused";
    return STUB_MARKERS.some((m) => raw.includes(m))
      ? "the answer body contains a dev stub marker"
      : undefined;
  });

  await rec.check("play-timeout", async () => {
    if (!day || !timeoutPromptId)
      return "no day response to take a prompt id from";
    const res = await get(
      "/api/v1/timeout",
      post({ dayId: day.dayId, promptId: timeoutPromptId }),
    );
    if (res.status !== 200) return `status ${res.status}, expected 200`;
    const parsedJson = parseJson(await res.text());
    if (!parsedJson.ok) return "the timeout body is not JSON";
    if (!TimeoutResponseSchema.safeParse(parsedJson.body).success)
      return "the timeout body fails the contract schema";
    return undefined;
  });
}

/**
 * Runs the smoke checks and returns the lines, the counts and whether every
 * check passed. Never throws for a failing site: failures are lines.
 */
export async function runSmoke(opts: SmokeOptions): Promise<SmokeResult> {
  // Defence in depth: scrub the cookie from every line. The cookie never enters
  // a line by construction (reasons are fixed strings, bodies are never quoted),
  // and the scrub only runs for realistic cookie lengths, so a short test value
  // cannot mangle unrelated words in the output.
  const cookie = opts.cookie;
  const redact =
    cookie && cookie.length >= 8
      ? (line: string): string => line.split(cookie).join("[redacted]")
      : (line: string): string => line;
  const rec = new Recorder(redact);
  const fetchFn = opts.fetchFn ?? fetch;
  const get = (path: string, init?: RequestInit): Promise<Response> =>
    fetchOrThrow(fetchFn, opts.origin, path, init);

  if (opts.mode === "private" && !opts.cookie) {
    // An unreachable origin is the clearest failure, so probe before the
    // cookie message: the runbook check runs this script with no cookie set.
    try {
      await get("/api/v1/health", { redirect: "manual" });
    } catch (error) {
      if (error instanceof SmokeConnectionError) {
        rec.fail("connect", `cannot reach ${error.origin} (connection failed)`);
        return rec.result();
      }
      throw error;
    }
    rec.fail(
      "cookie",
      "HEBBEL_SMOKE_COOKIE is not set; --expect-private needs the gate cookie (the value of hebbel_gate after signing in).",
    );
    return rec.result();
  }

  // The cookie is sent only in private mode, and only from the environment.
  const headers: Record<string, string> =
    opts.mode === "private" && opts.cookie
      ? { cookie: `hebbel_gate=${opts.cookie}` }
      : {};

  try {
    if (opts.mode === "gated") await runGatedChecks(rec, get, opts.origin);
    else
      await runOpenChecks(
        rec,
        (path, init) =>
          get(path, { ...init, headers: { ...headers, ...init?.headers } }),
        opts,
      );
  } catch (error) {
    if (error instanceof SmokeConnectionError) {
      rec.fail("connect", `cannot reach ${error.origin} (connection failed)`);
    } else {
      throw error;
    }
  }
  return rec.result();
}
