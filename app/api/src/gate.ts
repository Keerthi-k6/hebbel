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
 * carries no-store and noindex. The page needs no script, and its one inline style block
 * is allowed by hash, so the CSP has no 'unsafe-inline'.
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

/**
 * The gate page's stylesheet (B-25): the pixel look of the site on a phone-first page. The
 * theme's tokens written out (dark #05080a, theme green, the system monospace stack): no web
 * font, no image, no external request, no script. It sits in one style element, and the
 * page's CSP allows exactly that block by its SHA-256 hash (GATE_STYLE_HASH), so the policy
 * still has no 'unsafe-inline'. Edit the CSS and the hash test fails until the hash is
 * recomputed.
 */
export const GATE_CSS = `*{box-sizing:border-box}
html{background:#05080a;color-scheme:dark}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px 16px;background:#05080a;color:#d8ffe6;font:16px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,"Courier New",monospace}
main{width:100%;max-width:360px}
.brand{display:flex;align-items:center;gap:8px;margin:0 0 24px;color:#8df7af;font-weight:700;letter-spacing:.12em}
.mark{width:14px;height:14px;background:#8df7af;box-shadow:0 0 10px rgba(68,245,145,.4)}
h1{margin:0 0 8px;font-size:28px;line-height:1.2;letter-spacing:.08em;color:#8df7af}
p{margin:0 0 16px;color:#9db8a6}
label{display:block;margin:0 0 8px;font-size:14px;color:#d8ffe6}
input{display:block;width:100%;min-height:48px;margin:0 0 16px;padding:0 12px;border:1px solid #3a5546;border-radius:8px;background:#0d1511;color:#d8ffe6;font:inherit;font-size:16px}
input:focus-visible,button:focus-visible{outline:2px solid #3dff7a;outline-offset:2px}
button{display:block;width:100%;min-height:56px;padding:0 16px;border:1px solid #8df7af;border-radius:8px;background:#8df7af;color:#07190d;font:inherit;font-size:16px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;cursor:pointer}
button:hover{background:#b8ffca;border-color:#b8ffca}
.error{margin:0 0 16px;padding:8px 12px;border-left:4px solid #ffb347;background:#0d1511;color:#ffb347;font-size:14px}`;

/**
 * The SHA-256 of GATE_CSS in CSP source form ('sha256-' plus base64). A test recomputes it
 * from GATE_CSS with Web Crypto and fails on any drift.
 */
export const GATE_STYLE_HASH =
  "sha256-Tzvkg5BbENmkbPaME3FqxmQHpkSbyQRx6j2hLEiNujE=";

/** The gate page's CSP: nothing allowed but the form post and the one hashed style block. */
export const GATE_CSP = `default-src 'none'; style-src '${GATE_STYLE_HASH}'; form-action 'self'`;

/**
 * The gate page: the pixel look, no script, no external URL. The message is one of this
 * module's fixed strings, never player input.
 */
export function gatePage(message?: string): string {
  const note =
    message === undefined
      ? ""
      : `<p class="error" role="alert">${message}</p>\n`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#05080a">
<title>Hebbel</title>
<style>${GATE_CSS}</style>
</head>
<body>
<main>
<p class="brand"><span class="mark" aria-hidden="true"></span>HEBBEL</p>
<h1>Hebbel</h1>
<p>This site is private. Enter the passphrase to continue.</p>
${note}<form method="post" action="${GATE_PATH}">
<label for="passphrase">Passphrase</label>
<input id="passphrase" name="passphrase" type="password" autocomplete="current-password" required>
<button type="submit">Continue</button>
</form>
</main>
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
      "content-security-policy": GATE_CSP,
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
