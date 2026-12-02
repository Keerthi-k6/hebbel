import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { PLACEHOLDER_SITE_URL as SITE_PLACEHOLDER } from "../layouts/site";
import { buildRobots } from "../pages/robots.txt";
import { buildSitemap } from "../pages/sitemap.xml";
import {
  buildHeadersFile,
  collectInlineScriptHashes,
  contentSecurityPolicy,
  HSTS_MAX_AGE,
  hashScriptBody,
  inlineScriptHashes,
  PLACEHOLDER_SITE_URL,
  publicSwitchError,
  readEnv,
  run,
} from "./headers";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// Fixtures live under the repository's .cache (ADR-011), never in dist.
const OUT = join(WEB, ".cache", "headers");

/** Writes a fake dist folder and returns its path. */
function dist(name: string, files: Record<string, string>): string {
  const dir = join(OUT, name);
  rmSync(dir, { recursive: true, force: true });
  for (const [rel, content] of Object.entries(files)) {
    const path = join(dir, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return dir;
}

const page = (body: string) =>
  `<!doctype html><html><head><title>Hebbel</title></head><body>${body}</body></html>`;

const INLINE_ONE = 'console.log("inline one")';
const INLINE_TWO = 'console.log("inline two")';
const ONE_HASH = hashScriptBody(INLINE_ONE);
const TWO_HASH = hashScriptBody(INLINE_TWO);

/** The CSP value of a headers file, for directive-level assertions. */
function cspOf(file: string): string {
  const csp = /Content-Security-Policy: (.*)/.exec(file)?.[1];
  expect(csp, file).toBeDefined();
  return csp ?? "";
}

describe("buildHeadersFile", () => {
  it("sets the hardening headers for all paths, with no third-party origin", () => {
    const file = buildHeadersFile({ indexable: false, inlineScriptHashes: [] });
    expect(file).toContain(
      "Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    );
    expect(file).toContain("X-Content-Type-Options: nosniff");
    expect(file).toContain("Referrer-Policy: strict-origin-when-cross-origin");
    expect(file).toContain("X-Frame-Options: DENY");
    expect(file).toContain(
      "Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()",
    );
    // HSTS (D-106): one year, no includeSubDomains, no preload for v1.
    expect(file).toContain(
      `Strict-Transport-Security: max-age=${HSTS_MAX_AGE}`,
    );
    // Failure path: the value is asserted exactly, so a weakened max-age, an
    // includeSubDomains or a preload directive fails the test.
    expect(file).not.toMatch(/max-age=(?!31536000\b)\d+/);
    expect(file).not.toContain("includeSubDomains");
    expect(file).not.toContain("preload");
    // One origin: the file names no URL at all (ADR-004, ADR-012).
    expect(file).not.toMatch(/https?:\/\//);
    expect(file).not.toMatch(/\b(unsafe-eval|unsafe-hashes)\b/);
  });

  it("adds the robots header while private and drops it when indexable", () => {
    expect(
      buildHeadersFile({ indexable: false, inlineScriptHashes: [] }),
    ).toContain("X-Robots-Tag: noindex, nofollow, noarchive");
    expect(
      buildHeadersFile({ indexable: true, inlineScriptHashes: [] }),
    ).not.toContain("X-Robots-Tag");
  });

  it("ships HSTS on private and indexable builds alike", () => {
    for (const indexable of [false, true]) {
      expect(buildHeadersFile({ indexable, inlineScriptHashes: [] })).toContain(
        `Strict-Transport-Security: max-age=${HSTS_MAX_AGE}`,
      );
    }
  });

  it("lists one hash per inline script in script-src", () => {
    const csp = contentSecurityPolicy([ONE_HASH, TWO_HASH]);
    expect(csp).toContain(`script-src 'self' ${ONE_HASH} ${TWO_HASH}`);
    expect([...csp.matchAll(/'sha256-[^']+'/g)]).toHaveLength(2);
  });
});

describe("inline script hashes", () => {
  it("hashes inline script bodies and skips external and data scripts", () => {
    const html = page(
      `<script>${INLINE_ONE}</script>` +
        '<script src="/_astro/app.js"></script>' +
        '<script type="application/ld+json">{"a":1}</script>' +
        '<script type="importmap">{"imports":{}}</script>' +
        `<script type="module">${INLINE_TWO}</script>`,
    );
    expect(inlineScriptHashes(html)).toEqual([ONE_HASH, TWO_HASH]);
  });

  it("builds the file from a fixture dist with one inline script and one page without (criterion 7)", () => {
    const dir = dist("hashes", {
      "index.html": page(`<script>${INLINE_ONE}</script>`),
      // A page with no inline script: an external bundle and a JSON-LD block only.
      "about/index.html": page(
        '<script src="/_astro/app.js"></script><script type="application/ld+json">{"a":1}</script>',
      ),
    });
    const hashes = collectInlineScriptHashes(dir);
    expect(hashes).toHaveLength(1);
    // The hash is the SHA-256 of the script body, recomputed here from the fixture.
    const expected = `'sha256-${createHash("sha256").update(INLINE_ONE).digest("base64")}'`;
    expect(hashes).toEqual([expected]);
    const file = buildHeadersFile({
      indexable: false,
      inlineScriptHashes: hashes,
    });
    const csp = cspOf(file);
    expect([...csp.matchAll(/'sha256-[^']+'/g)]).toHaveLength(1);
    expect(csp).toContain(expected);
    // Failure path: a script added after hashing is not allowed by the CSP.
    const added = 'console.log("planted after hashing")';
    const addedHash = `'sha256-${createHash("sha256").update(added).digest("base64")}'`;
    expect(csp).not.toContain(addedHash);
    const after = collectInlineScriptHashes(
      dist("hashes-after", {
        "index.html": page(
          `<script>${INLINE_ONE}</script><script>${added}</script>`,
        ),
      }),
    );
    expect(after).toHaveLength(2);
    expect(
      buildHeadersFile({ indexable: false, inlineScriptHashes: hashes }),
    ).not.toContain(addedHash);
  });

  it("produces the same file for the same dist, whatever the page order", () => {
    const a = dist("stable-a", {
      "index.html": page(`<script>${INLINE_ONE}</script>`),
      "z/index.html": page(`<script>${INLINE_TWO}</script>`),
    });
    const b = dist("stable-b", {
      "z/index.html": page(`<script>${INLINE_TWO}</script>`),
      "index.html": page(`<script>${INLINE_ONE}</script>`),
    });
    expect(collectInlineScriptHashes(a)).toEqual(collectInlineScriptHashes(b));
  });
});

describe("the public switch guard", () => {
  it("refuses the switch without a real https origin", () => {
    for (const env of [
      { PUBLIC_SITE_INDEXABLE: "true" },
      { PUBLIC_SITE_INDEXABLE: "true", PUBLIC_SITE_URL: "" },
      { PUBLIC_SITE_INDEXABLE: "true", PUBLIC_SITE_URL: "  " },
      { PUBLIC_SITE_INDEXABLE: "true", PUBLIC_SITE_URL: "not a url" },
      { PUBLIC_SITE_INDEXABLE: "true", PUBLIC_SITE_URL: PLACEHOLDER_SITE_URL },
      {
        PUBLIC_SITE_INDEXABLE: "true",
        PUBLIC_SITE_URL: "https://hebbel.invalid/path",
      },
      { PUBLIC_SITE_INDEXABLE: "true", PUBLIC_SITE_URL: "http://example.test" },
      {
        PUBLIC_SITE_INDEXABLE: "true",
        PUBLIC_SITE_URL: "https://localhost:4321",
      },
      { PUBLIC_SITE_INDEXABLE: "true", PUBLIC_SITE_URL: "https://127.0.0.1/" },
    ]) {
      expect(publicSwitchError(env), JSON.stringify(env)).toBeDefined();
    }
  });

  it("allows the switch with a real origin and never fires while private", () => {
    expect(
      publicSwitchError({
        PUBLIC_SITE_INDEXABLE: "true",
        PUBLIC_SITE_URL: "https://example.test",
      }),
    ).toBeUndefined();
    // A private build may point anywhere: the guard is about going public.
    expect(publicSwitchError({})).toBeUndefined();
    expect(
      publicSwitchError({ PUBLIC_SITE_URL: "http://localhost:8787" }),
    ).toBeUndefined();
  });

  it("keeps the placeholder in step with the site layout (drift guard)", () => {
    expect(PLACEHOLDER_SITE_URL).toBe(SITE_PLACEHOLDER);
  });
});

describe("the runner", () => {
  it("writes dist/_headers for a built dist", () => {
    const dir = dist("run", {
      "index.html": page(`<script>${INLINE_ONE}</script>`),
    });
    expect(run(["node", "headers.ts", dir], {})).toBe(0);
    const written = readFileSync(join(dir, "_headers"), "utf8");
    expect(written).toContain("X-Robots-Tag: noindex, nofollow, noarchive");
    expect(cspOf(written)).toContain(ONE_HASH);
  });

  it("writes an indexable file when the switch is on and the URL is real", () => {
    const dir = dist("run-public", { "index.html": page("<p>Hebbel</p>") });
    expect(
      run(["node", "headers.ts", dir], {
        PUBLIC_SITE_INDEXABLE: "true",
        PUBLIC_SITE_URL: "https://example.test",
      }),
    ).toBe(0);
    expect(readFileSync(join(dir, "_headers"), "utf8")).not.toContain(
      "X-Robots-Tag",
    );
  });

  it("fails with a message, not a stack trace, on a bad switch or a missing dist", () => {
    expect(
      run(["node", "headers.ts", "--check-env"], {
        PUBLIC_SITE_INDEXABLE: "true",
      }),
    ).toBe(1);
    expect(run(["node", "headers.ts", join(OUT, "missing")], {})).toBe(2);
    expect(run(["node", "headers.ts"], {})).toBe(2);
  });
});

describe("the one switch flips everything together (criterion 5)", () => {
  const privateEnv = {};
  const publicEnv = {
    PUBLIC_SITE_URL: "https://example.test",
    PUBLIC_SITE_INDEXABLE: "true",
  };

  it("the meta robots tag follows isIndexable (existing behaviour in Base.astro)", () => {
    const src = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../layouts/Base.astro"),
      "utf8",
    );
    expect(src).toContain(
      'isIndexable(env) && !noindex ? "index, follow" : "noindex, nofollow"',
    );
  });

  it("robots.txt flips between disallow and allow", () => {
    expect(buildRobots(privateEnv)).toContain("Disallow: /");
    expect(buildRobots(publicEnv)).toContain("Allow: /");
  });

  it("the _headers robots header is there while private and gone when public", () => {
    expect(
      buildHeadersFile({ indexable: false, inlineScriptHashes: [] }),
    ).toContain("X-Robots-Tag");
    expect(
      buildHeadersFile({ indexable: true, inlineScriptHashes: [] }),
    ).not.toContain("X-Robots-Tag");
  });

  it("the sitemap output follows the site origin", () => {
    // The sitemap today changes with the site URL only: whether the private build
    // should also empty it is an open question for the planner, because that needs
    // src/pages/sitemap.xml.ts, which is outside this task's allowed files.
    expect(buildSitemap(privateEnv, [])).toContain("https://hebbel.invalid/");
    expect(buildSitemap(publicEnv, [])).toContain("https://example.test/");
  });
});

describe("readEnv", () => {
  it("reads only the two public variables", () => {
    expect(
      readEnv({
        PUBLIC_SITE_URL: "https://example.test",
        PUBLIC_SITE_INDEXABLE: "true",
        PUBLIC_STATIC_DEMO: "1",
        JUDGE_MODE: "dev-stub",
      }),
    ).toEqual({
      PUBLIC_SITE_URL: "https://example.test",
      PUBLIC_SITE_INDEXABLE: "true",
    });
  });
});

afterAll(() => rmSync(OUT, { recursive: true, force: true }));
