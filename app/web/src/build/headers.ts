/**
 * The _headers file for the live build (P2-03). The build:live script runs this
 * after the build and after the leak check: it scans every .html file under dist,
 * inline <script> body with node:crypto and writes dist/_headers next to the
 * built site. Wrangler reads _headers from the assets directory and uploads it
 * with the static assets, so Cloudflare serves the headers on every path.
 *
 * Usage (from app/web/):
 *   node --no-warnings --experimental-strip-types src/build/headers.ts dist
 *   node --no-warnings --experimental-strip-types src/build/headers.ts --check-env
 *
 * No packages: node builtins only, run under --experimental-strip-types. This file
 * imports nothing from src/layouts/site.ts on purpose: site.ts imports ./demo
 * without an extension, which node's ESM loader cannot resolve, and the tsconfig's
 * bundler resolution forbids adding one. The one shared constant is repeated here
 * and cross-checked by headers.test.ts, like the strings in check-live-dist.ts.
 *
 * The one switch (go-live runbook section 14): PUBLIC_SITE_INDEXABLE=true makes
 * the site public. The build refuses it while PUBLIC_SITE_URL is missing, the
 * placeholder, http or a localhost address, so an indexable build can never ship
 * at a URL that is not the real one. Without the switch everything stays private.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Must match PLACEHOLDER_SITE_URL in src/layouts/site.ts (a test cross-checks). */
export const PLACEHOLDER_SITE_URL = "https://hebbel.invalid";

/** HSTS lifetime in seconds: one year (audit:headers wants at least 180 days). */
export const HSTS_MAX_AGE = 31_536_000;

export interface HeadersEnv {
  PUBLIC_SITE_URL?: string;
  PUBLIC_SITE_INDEXABLE?: string;
}

export interface HeadersInput {
  /** False (the default) adds X-Robots-Tag: noindex, nofollow, noarchive. */
  indexable: boolean;
  /** One 'sha256-...' source per inline script body found in dist. */
  inlineScriptHashes: readonly string[];
}

/** Reads the two public settings from the process environment. */
export function readEnv(env: Record<string, string | undefined>): HeadersEnv {
  return {
    PUBLIC_SITE_URL: env.PUBLIC_SITE_URL,
    PUBLIC_SITE_INDEXABLE: env.PUBLIC_SITE_INDEXABLE,
  };
}

const LOOPBACK_HOSTS = /^(localhost|127\.0\.0\.1|::1|\[::1\])$/;

/**
 * Why the public switch cannot flip yet, or undefined when it can. Only the two
 * public variables are input; anything else about the build stays as it is.
 */
export function publicSwitchError(env: HeadersEnv): string | undefined {
  if (env.PUBLIC_SITE_INDEXABLE !== "true") return undefined;
  const stayPrivate =
    "Set PUBLIC_SITE_URL to the real https origin (no trailing slash), or unset PUBLIC_SITE_INDEXABLE to stay private.";
  const raw = env.PUBLIC_SITE_URL?.trim() ?? "";
  if (raw === "") {
    return `PUBLIC_SITE_INDEXABLE=true needs a site URL. ${stayPrivate}`;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return `PUBLIC_SITE_URL (${raw}) is not a URL. ${stayPrivate}`;
  }
  if (url.protocol !== "https:") {
    return `PUBLIC_SITE_URL (${raw}) is not https. ${stayPrivate}`;
  }
  if (url.origin === PLACEHOLDER_SITE_URL) {
    return `PUBLIC_SITE_URL is still the placeholder (${PLACEHOLDER_SITE_URL}). ${stayPrivate}`;
  }
  if (LOOPBACK_HOSTS.test(url.hostname)) {
    return `PUBLIC_SITE_URL (${raw}) is a localhost address. ${stayPrivate}`;
  }
  return undefined;
}

/**
 * The content security policy for the one origin (ADR-004: site and API share it,
 * so connect-src is 'self' and no third-party origin appears anywhere; ADR-012:
 * no third-party scripts). One hash per inline script body: a script that is not
 * in the built pages is not executed.
 */
export function contentSecurityPolicy(
  inlineScriptHashes: readonly string[],
): string {
  const scriptSrc = ["'self'", ...inlineScriptHashes].join(" ");
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // 'unsafe-inline' for styles: React writes inline style attributes on the game
    // island, and style attributes cannot be covered by hashes or nonces.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

/** The _headers file for one build. Pure: same input, same text. */
export function buildHeadersFile({
  indexable,
  inlineScriptHashes,
}: HeadersInput): string {
  const lines = [
    "/*",
    `  Content-Security-Policy: ${contentSecurityPolicy(inlineScriptHashes)}`,
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  X-Frame-Options: DENY",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()",
    // HSTS (go-live privacy check section 5, D-106): https-only site, one year.
    // No includeSubDomains and no preload for v1: the workers.dev host has no
    // subdomains to protect and a later custom domain may host others.
    `  Strict-Transport-Security: max-age=${HSTS_MAX_AGE}`,
  ];
  // The header twin of the robots meta and robots.txt (go-live runbook section 14).
  if (!indexable) {
    lines.push("  X-Robots-Tag: noindex, nofollow, noarchive");
  }
  return `${lines.join("\n")}\n`;
}

/** The CSP hash source of one inline script body, as script-src expects it. */
export function hashScriptBody(body: string): string {
  return `'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`;
}

/** Script types that are data blocks, not executed code (JSON-LD, import maps). */
const DATA_SCRIPT_TYPES =
  /^(application\/ld\+json|application\/json|importmap)$/i;

const SCRIPT_TAG = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;

/** The hashes of the inline scripts in one HTML page, in page order. */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const match of html.matchAll(SCRIPT_TAG)) {
    const attrs = match[1] ?? "";
    const body = match[2] ?? "";
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const type = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const value = (type?.[1] ?? type?.[2] ?? type?.[3] ?? "").toLowerCase();
    if (DATA_SCRIPT_TYPES.test(value)) continue;
    hashes.push(hashScriptBody(body));
  }
  return hashes;
}

function listHtmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listHtmlFiles(path);
    return path.endsWith(".html") ? [path] : [];
  });
}

/**
 * Every inline script hash in the built site, deduplicated and sorted, so the
 * same dist always produces the same _headers file. One CSP for all paths: the
 * union of the pages' inline scripts.
 */
export function collectInlineScriptHashes(distDir: string): string[] {
  const hashes = new Set<string>();
  for (const path of listHtmlFiles(distDir)) {
    for (const hash of inlineScriptHashes(readFileSync(path, "utf8"))) {
      hashes.add(hash);
    }
  }
  return [...hashes].sort();
}

/**
 * Scans dist and writes dist/_headers. Returns what was written, for the runner's
 * summary line and the tests.
 */
export function writeHeadersFile(
  distDir: string,
  env: HeadersEnv,
): { indexable: boolean; hashes: string[] } {
  const indexable = env.PUBLIC_SITE_INDEXABLE === "true";
  const hashes = collectInlineScriptHashes(distDir);
  writeFileSync(
    join(distDir, "_headers"),
    buildHeadersFile({ indexable, inlineScriptHashes: hashes }),
  );
  return { indexable, hashes };
}

export function run(argv: readonly string[], env: HeadersEnv): number {
  if (argv[2] === "--check-env") {
    const error = publicSwitchError(env);
    if (error) {
      console.error(`build:live: ${error}`);
      return 1;
    }
    console.log(
      env.PUBLIC_SITE_INDEXABLE === "true"
        ? "build:live: public switch on, site URL ok"
        : "build:live: private build (default)",
    );
    return 0;
  }
  const dist = argv[2];
  if (!dist) {
    console.error(
      "usage: node --no-warnings --experimental-strip-types src/build/headers.ts <dist|--check-env>",
    );
    return 2;
  }
  const error = publicSwitchError(env);
  if (error) {
    console.error(`build:live: ${error}`);
    return 1;
  }
  let result: ReturnType<typeof writeHeadersFile>;
  try {
    result = writeHeadersFile(dist, env);
  } catch (cause) {
    console.error(
      `headers: cannot write _headers in ${dist}: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
    return 2;
  }
  console.log(
    `headers: wrote dist/_headers with ${result.hashes.length} inline script hash(es) (${
      result.indexable ? "indexable" : "noindex"
    })`,
  );
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(run(process.argv, readEnv(process.env)));
}
