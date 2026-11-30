/**
 * Static demo helpers (P1-84): flag reading, the base path, the demo line and the guard.
 * Pure functions with the environment passed in, so tests need no build.
 *
 * The static demo is the flagged exception to ADR-012: only the build with
 * PUBLIC_STATIC_DEMO=1 bundles the fixture day's accepted answers, and it can never
 * be indexable. astro.config.mjs calls the guard at load time, so a build that
 * combines the two fails fast instead of shipping a leaky site.
 */

export interface DemoEnv {
  PUBLIC_STATIC_DEMO?: unknown;
  PUBLIC_BASE_PATH?: unknown;
  PUBLIC_SITE_INDEXABLE?: unknown;
}

/** The only flag value that turns the demo on. Anything else is a normal build. */
export const STATIC_DEMO_FLAG = "1";

/** True only when the demo flag is exactly "1". */
export function isStaticDemo(env: DemoEnv): boolean {
  return env.PUBLIC_STATIC_DEMO === STATIC_DEMO_FLAG;
}

/**
 * The base path with a leading and a trailing slash; "/" when unset or empty.
 * "fly-through-demo" and "/fly-through-demo/" both become "/fly-through-demo/".
 */
export function demoBasePath(env: DemoEnv): string {
  const raw =
    typeof env.PUBLIC_BASE_PATH === "string" ? env.PUBLIC_BASE_PATH.trim() : "";
  const trimmed = raw.replace(/^\/+|\/+$/g, "");
  return trimmed === "" ? "/" : `/${trimmed}/`;
}

/** Prefixes a root-absolute site path with the base path. "/" keeps the path as is. */
export function withBasePath(base: string, path: string): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (base === "/") return p;
  return `${base.replace(/\/+$/, "")}${p}`;
}

/** The visible demo line. Every page shows it when the flag is set. */
export const DEMO_LINE =
  "This is a demo with sample prompts. Your scores stay on this device.";

/**
 * Marker string for the demo bundle. The stand-in client uses it in its storage key,
 * so the build tests can prove which build carries the demo code: present with the
 * flag, absent without it.
 */
export const DEMO_MARKER = "__HEBBEL_STATIC_DEMO__";

/**
 * The demo ships fixture answers and must stay out of search results, so it can
 * never be combined with an indexable site. Throws when both are set.
 */
export function assertDemoGuard(env: DemoEnv): void {
  if (isStaticDemo(env) && env.PUBLIC_SITE_INDEXABLE === "true") {
    throw new Error(
      "PUBLIC_STATIC_DEMO=1 cannot be combined with PUBLIC_SITE_INDEXABLE=true: the demo ships sample answers and must stay noindex.",
    );
  }
}
