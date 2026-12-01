/**
 * P2-19: the in-Worker passphrase gate for the private phase (D-115, go-live 6b). In
 * production every request — static assets and /api/v1 alike — passes only with a valid
 * gate cookie; without one the Worker answers with a small passphrase page (403), and a
 * correct POST sets the cookie and redirects back to the site. The gate is inert unless
 * the raw env says production, and the public switch `GATE_ENABLED = "0"` turns it off
 * for the public phase (go-live step 14) without a code change.
 *
 * Secrets and privacy: the passphrase lives only in the ACCESS_PASSPHRASE Worker secret,
 * read from the raw env like the other production flags (the config schema strips unknown
 * keys). It is compared in constant time through SHA-256 digests, so neither content nor
 * length leaks, and it is never logged, echoed or stored. The cookie holds an expiry and
 * an HMAC-SHA256 signature keyed from SESSION_SALT_SEED through a distinct purpose
 * string, so it shares no key material with the session hashes. Every gate response
 * carries no-store and noindex, and the page needs no inline script, so a strict CSP
 * holds without a hash.
 */
import { logEvent, routePattern } from "./obs";

type RawEnv = Record<string, unknown>;

/** The gate cookie name. The smoke script sends the same name (HEBBEL_SMOKE_COOKIE). */
export const GATE_COOKIE = "hebbel_gate";

/** The one path the gate form posts to. It is Worker code, never a built asset. */
export const GATE_PATH = "/gate";

/** How long a gate cookie lasts (an estimate: 30 days, comfortable on a phone). */
export const GATE_COOKIE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Pacing for wrong passphrase attempts (estimates, D-115: a per-isolate counter with a
 * short lockout is enough for the private phase). A short delay on every wrong try plus
 * a lockout after a handful of fails makes cheap brute force pointless.
 */
export const PASSPHRASE_FAIL_DELAY_MS = 500;
export const PASSPHRASE_MAX_FAILS = 5;
export const PASSPHRASE_LOCKOUT_MS = 60_000;

/**
 * The distinct purpose string that derives the cookie key from the session seed (the
 * same derivation pattern as session.ts, a different domain string, so the gate cookie
 * key and the session salt never share material).
 */
const GATE_KEY_PURPOSE = "gate-cookie:v1";

const enc = new TextEncoder();

const hex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );

async function hmacHex(
  key: string | CryptoKey,
  message: string,
): Promise<string> {
  const k =
    typeof key === "string"
      ? await crypto.subtle.importKey(
          "raw",
          enc.encode(key),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        )
      : key;
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

/**
 * Constant-time string comparison: the loop always scans the full length and folds the
 * length difference into the same accumulator, so it has no early exit. Tests assert
 * this by structure (equal and unequal lengths, first- and last-character differences),
 * not by timing.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function sha256Hex(value: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(value)));
}

/** The gate is on only in production, and only while the public switch does not say "0". */
export function gateActive(env: object): boolean {
  const e = env as RawEnv;
  return e.ENVIRONMENT === "production" && e.GATE_ENABLED !== "0";
}

/**
 * The fail-closed rule: with the gate on and the passphrase secret missing or empty,
 * every route must stay 500-closed. The texts name fields, never values.
 */
export function gateProblems(env: object): string[] {
  if (!gateActive(env)) return [];
  const pass = (env as RawEnv).ACCESS_PASSPHRASE;
  if (typeof pass !== "string" || pass.length === 0) {
    return ["ACCESS_PASSPHRASE is missing or empty"];
  }
  return [];
}

/** The derived cookie key, cached per isolate (one derivation per seed, not per request). */
let keyCache: { seed: string; key: Promise<CryptoKey> } | undefined;

function gateKey(seed: string): Promise<CryptoKey> {
  if (keyCache?.seed !== seed) {
    keyCache = {
      seed,
      key: hmacHex(seed, GATE_KEY_PURPOSE).then((material) =>
        crypto.subtle.importKey(
          "raw",
          enc.encode(material),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        ),
      ),
    };
  }
  return keyCache.key;
}

/** `<expiry ms>.<hmac>`: the cookie holds the expiry and the signature over it (D-115). */
export async function gateCookieValue(
  env: object,
  nowMs: number,
): Promise<string> {
  const seed = (env as RawEnv).SESSION_SALT_SEED;
  if (typeof seed !== "string" || seed.length === 0) {
    throw new Error("gate: SESSION_SALT_SEED is missing");
  }
  const expiresAt = nowMs + GATE_COOKIE_TTL_MS;
  const sig = await hmacHex(await gateKey(seed), String(expiresAt));
  return `${expiresAt}.${sig}`;
}

function cookieValue(header: string | null, name: string): string | null {
  if (header === null) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return null;
}

/** A bad or expired cookie is treated as absent: the caller gates the request. */
export async function verifyGateCookie(
  env: object,
  cookieHeader: string | null,
  nowMs: number,
): Promise<boolean> {
  const raw = cookieValue(cookieHeader, GATE_COOKIE);
  if (raw === null) return false;
  const dot = raw.indexOf(".");
  if (dot === -1) return false;
  const expiresAt = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!/^\d+$/.test(expiresAt) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  if (Number(expiresAt) <= nowMs) return false;
  const seed = (env as RawEnv).SESSION_SALT_SEED;
  if (typeof seed !== "string" || seed.length === 0) return false;
  const expected = await hmacHex(await gateKey(seed), expiresAt);
  return timingSafeEqual(expected, sig);
}

/**
 * The passphrase check: SHA-256 digests of both sides compared in constant time, so the
 * comparison never leaks the secret's content or length. The passphrase itself is never
 * stored, logged or echoed.
 */
export async function passphraseOk(
  env: object,
  submitted: string,
): Promise<boolean> {
  const pass = (env as RawEnv).ACCESS_PASSPHRASE;
  if (typeof pass !== "string" || pass.length === 0) return false;
  const a = await sha256Hex(submitted);
  const b = await sha256Hex(pass);
  return timingSafeEqual(a, b);
}

/** The per-isolate attempt budget (D-115): enough to stop cheap guessing, no storage. */
export interface GatePacer {
  fail(nowMs: number): void;
  locked(nowMs: number): boolean;
  reset(): void;
}

export function createGatePacer(
  maxFails = PASSPHRASE_MAX_FAILS,
  lockoutMs = PASSPHRASE_LOCKOUT_MS,
): GatePacer {
  let fails = 0;
  let lockedUntil = 0;
  return {
    fail(nowMs: number): void {
      fails += 1;
      if (fails >= maxFails) lockedUntil = nowMs + lockoutMs;
    },
    locked(nowMs: number): boolean {
      if (lockedUntil !== 0 && nowMs >= lockedUntil) {
        fails = 0;
        lockedUntil = 0;
        return false;
      }
      return lockedUntil > nowMs;
    },
    reset(): void {
      fails = 0;
      lockedUntil = 0;
    },
  };
}

/** The gate page: plain HTML, no inline script or style, so a strict CSP needs no hash. */
export function gatePage(message?: string): string {
  const note = message === undefined ? "" : `<p role="alert">${message}</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Hebbel</title>
</head>
<body>
<h1>Hebbel</h1>
<p>This site is private. Enter the passphrase to continue.</p>
${note}<form method="post" action="${GATE_PATH}">
<label for="passphrase">Passphrase</label>
<input id="passphrase" name="passphrase" type="password" autocomplete="current-password" required>
<button type="submit">Continue</button>
</form>
</body>
</html>
`;
}

/** The generic failure text: the same for a wrong passphrase and a locked-out run. */
const NOT_ACCEPTED = "That passphrase was not accepted. Try again in a moment.";
const LOCKED_OUT = "Too many attempts. Try again in a minute.";

function pageResponse(status: 403, message?: string): Response {
  return new Response(gatePage(message), {
    status,
    headers: {
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; form-action 'self'",
      "content-type": "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex",
    },
  });
}

function redirectResponse(cookie: string): Response {
  return new Response(null, {
    status: 303,
    headers: {
      "cache-control": "no-store",
      location: "/",
      "set-cookie": `${GATE_COOKIE}=${cookie}; Max-Age=${Math.floor(
        GATE_COOKIE_TTL_MS / 1000,
      )}; Path=/; HttpOnly; Secure; SameSite=Strict`,
    },
  });
}

async function submittedPassphrase(req: Request): Promise<string | null> {
  try {
    const value = (await req.formData()).get("passphrase");
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface GateDeps {
  now: () => Date;
  /** Overridable for tests; production uses the constants above (estimates). */
  failDelayMs?: number;
  maxFails?: number;
  lockoutMs?: number;
}

/** The middleware shape app.ts wires in: env and the raw request, Hono-free. */
export type GateHandler = (
  env: object,
  req: Request,
  next: () => Promise<void>,
) => Promise<Response | undefined>;

/**
 * Builds the gate middleware. Runs before every route and before the request log, so a
 * gated request produces exactly one log line (the gate's own request line) and never a
 * route response. With the gate off, or while the fail-closed rule is broken (the config
 * guard in the next middleware answers 500 on every route), it only calls next().
 */
export function createGate(deps: GateDeps): GateHandler {
  const pacer = createGatePacer(deps.maxFails, deps.lockoutMs);
  const failDelayMs = deps.failDelayMs ?? PASSPHRASE_FAIL_DELAY_MS;
  return async (env, req, next) => {
    const passThrough = async (): Promise<undefined> => {
      await next();
      return undefined;
    };
    if (!gateActive(env)) return passThrough();
    if (gateProblems(env).length > 0) return passThrough();
    const started = performance.now();
    const path = routePattern(new URL(req.url).pathname);
    const line = (status: number): void => {
      logEvent({
        event: "request",
        route: path,
        status,
        ms: Math.round(performance.now() - started),
      });
    };
    if (new URL(req.url).pathname === GATE_PATH && req.method === "POST") {
      const nowMs = deps.now().getTime();
      if (pacer.locked(nowMs)) {
        line(403);
        return pageResponse(403, LOCKED_OUT);
      }
      const submitted = await submittedPassphrase(req);
      if (submitted !== null && (await passphraseOk(env, submitted))) {
        pacer.reset();
        line(303);
        return redirectResponse(await gateCookieValue(env, nowMs));
      }
      pacer.fail(nowMs);
      await wait(failDelayMs);
      line(403);
      return pageResponse(403, NOT_ACCEPTED);
    }
    if (
      await verifyGateCookie(
        env,
        req.headers.get("cookie"),
        deps.now().getTime(),
      )
    ) {
      return passThrough();
    }
    line(403);
    return pageResponse(403);
  };
}
