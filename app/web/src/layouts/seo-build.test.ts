import { spawnSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_LINE, DEMO_MARKER } from "./demo";
import { productionAssetsDirectory } from "./wrangler-assets";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ROOT = resolve(WEB, "../..");
const OUT = join(WEB, ".cache", "seo-build");
const SITE = "https://example.test";
// The go-live build (runbook step 8): the private Worker URL, PUBLIC_SITE_INDEXABLE
// and PUBLIC_STATIC_DEMO unset. A reserved example host, never a real site.
const PROD_SITE = "https://hebbel-api.example.workers.dev";

function build(outDir: string, env: Record<string, string>) {
  const res = spawnSync("npx", ["astro", "build", "--outDir", outDir], {
    cwd: WEB,
    encoding: "utf8",
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: "1",
      NODE_ENV: "production",
      ...env,
    },
  });
  if (res.status !== 0) {
    throw new Error(`astro build failed: ${res.stdout}${res.stderr}`);
  }
}

function textFiles(dir: string): string[] {
  // Built _astro/*.js is not scanned: the bundle holds common words (math, continue)
  // that match short answers, so it would only produce false alarms.
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return textFiles(p);
    return /\.(html|xml|txt)$/.test(p) ? [p] : [];
  });
}

/** Every file below dir, bundles included (the demo-absence scan needs the js). */
function allFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return allFiles(p);
    return [p];
  });
}

const read = (p: string) => readFileSync(join(OUT, "indexable", p), "utf8");
const readIn = (dir: string, p: string) =>
  readFileSync(join(OUT, dir, p), "utf8");

/** The private-build guard every page must pass: the robots meta. */
const hasNoindex = (html: string): boolean =>
  html.includes('content="noindex, nofollow"');

/** Today as a day id in UTC, the same convention the archive loader uses. */
const todayId = () => new Date().toISOString().slice(0, 10);

/** Every answer string of one day file: display names, ids and aliases. */
function dayAnswers(file: string): string[] {
  const day = JSON.parse(readFileSync(file, "utf8")) as {
    prompts: {
      answers: { id: string; display: string; aliases: string[] }[];
    }[];
  };
  return day.prompts.flatMap((p) =>
    p.answers.flatMap((a) => [a.display, a.id, ...a.aliases]),
  );
}

/** The fixture day's answers: the demo's sample day, deterministic test needles. */
function fixtureAnswers(): string[] {
  return dayAnswers(join(WEB, "../../content/fixtures/day-fixture.json"));
}

/**
 * The open day's answers: the published day files at or after today (UTC), minus
 * every string a closed day already carries. The archive only ever builds days
 * strictly before today (ADR-014), so a closed day's page may contain its own
 * answers, explanations and source titles — a string riding along in there
 * ("Microsoft" inside "Microsoft Turing NLG") is published by design, not a leak.
 * Only an answer no closed day carries must appear nowhere. Empty when no open day
 * is published right now (every day file has closed): the scans then report that
 * instead of failing.
 */
function openAnswers(): string[] {
  const dir = join(ROOT, "content", "days");
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const closedText = files
    .filter((f) => f.slice(0, 10) < todayId())
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .join("\n");
  return files
    .filter((f) => f.slice(0, 10) >= todayId())
    .flatMap((f) => dayAnswers(join(dir, f)))
    .filter((a) => findLeaks(closedText, [a]).length === 0);
}

/**
 * The open day's identifying strings: its day id and prompt texts, minus the ones a
 * closed day's file already carries (days drafted before P2-47's uniqueness rule can
 * repeat a prompt text, and its archive page legitimately shows it).
 */
function openDayIdentifiers(): string[] {
  const dir = join(ROOT, "content", "days");
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const closedText = files
    .filter((f) => f.slice(0, 10) < todayId())
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .join("\n");
  return files
    .filter((f) => f.slice(0, 10) >= todayId())
    .flatMap((f) => {
      const day = JSON.parse(readFileSync(join(dir, f), "utf8")) as {
        dayId?: string;
        prompts?: { text: string }[];
      };
      return [day.dayId ?? "", ...(day.prompts?.map((p) => p.text) ?? [])];
    })
    .filter((s) => s.length > 3 && !closedText.includes(s));
}

function findLeaks(text: string, answers: readonly string[]): string[] {
  return answers.filter((a) => {
    // Answers under three characters are skipped on purpose: they would match
    // ordinary page text and only produce noise.
    if (a.length < 3) return false;
    const escaped = a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Lookarounds, not \b, so answers that start or end in symbols (C++) match.
    return new RegExp(`(?<!\\w)${escaped}(?!\\w)`, "i").test(text);
  });
}

/**
 * The owner brief's example panel (ops/design-brief-v9.md, "How to play") is
 * permanent site copy on the guide page, and D-071 allowlists its exact
 * strings here: the two rows and the closing line, which also names Qdrant.
 * Collision risk: a future live day that banks Pinecone or Qdrant as answers
 * would find them pre-published on the guide page. The allowlist is
 * exact-string, so the guard still fails on every other fixture answer and on
 * any appearance of these words outside the full panel strings.
 */
const BRIEF_EXAMPLE_PANEL = [
  "Pinecone — Slop — +5 pts",
  "Qdrant — Fine-tuned — +45 pts",
  "Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion.",
  // P2-12 (D-106): the privacy page names Groq as the judge processor. The same
  // sentence is allowlisted in demo-build.test.ts; exact-string, so a bare "Groq"
  // anywhere else still fails.
  "Typed answers, up to 60 characters, go to Groq, a third-party AI service, for scoring.",
  // The about page's own prose describes the game ("a tiny neural network
  // learns from it"). Exact-string: an open day whose answer is "Neural
  // Network" does not leak via this sentence; a bare "Neural Network"
  // anywhere else still fails.
  "Hebbel is a small daily game about AI and software. You answer seven prompts, and the rarer the correct answer, the more a tiny neural network learns from it.",
  // The site's meta description (pages/_pages.ts) carries the same phrase.
  // Exact-string, same reason.
  "Hebbel is a daily trivia game about AI and software. Seven typed prompts a day, and the rarer your correct answer, the more your small neural network learns.",
  // The layout's own asset markup (layouts/Base.astro and layouts/site.ts): the
  // favicon link, its MIME type and the default share image path. An open day
  // whose answers are "SVG" or "XML" does not leak via these tokens. Exact
  // strings: a bare "SVG" or "XML" anywhere else, in text or in another
  // attribute, still fails.
  "/favicon.svg",
  "/og-default.svg",
  'type="image/svg+xml"',
  // The inline SVG elements the components render (Mascot, Controls,
  // TitleScreen): the opening and closing tag tokens only. Same reason.
  "<svg",
  "</svg>",
  // The sitemap route and robots.txt (pages/sitemap.xml.ts, pages/robots.txt.ts):
  // the file name, the XML declaration and the response content type. Same reason.
  "/sitemap.xml",
  "<?xml version",
  "application/xml",
  // Astro's island runtime, inlined into every page that has a client island
  // (the about page included), calls Promise.resolve(. An open day whose answer
  // has the alias "Resolve" (12-18, DaVinci Resolve) does not leak via that
  // call. Exact-string, the call head only: a bare "Resolve" anywhere else
  // still fails.
  "Promise.resolve(",
];

function stripAllowlistedCopy(text: string): string {
  return BRIEF_EXAMPLE_PANEL.reduce((t, row) => t.replaceAll(row, ""), text);
}

describe("built site", () => {
  beforeAll(() => {
    rmSync(OUT, { recursive: true, force: true });
    build(join(OUT, "indexable"), {
      PUBLIC_SITE_URL: SITE,
      PUBLIC_SITE_INDEXABLE: "true",
    });
    build(join(OUT, "private"), {
      PUBLIC_SITE_URL: "",
      PUBLIC_SITE_INDEXABLE: "",
    });
    // The go-live build (runbook step 8): the private URL set, nothing else.
    build(join(OUT, "production"), {
      PUBLIC_SITE_URL: PROD_SITE,
      PUBLIC_SITE_INDEXABLE: "",
      PUBLIC_STATIC_DEMO: "",
    });
  }, 600_000);
  afterAll(() => rmSync(OUT, { recursive: true, force: true }));

  const pages: [string, string][] = [
    ["index.html", "/"],
    ["how-to-play/index.html", "/how-to-play/"],
    ["hall-of-fame/index.html", "/hall-of-fame/"],
    ["about/index.html", "/about/"],
    ["privacy/index.html", "/privacy/"],
    ["archive/index.html", "/archive/"],
  ];

  it.each(pages)("%s has head tags and valid JSON-LD", (file, path) => {
    const html = read(file);
    expect(html).toContain(`<link rel="canonical" href="${SITE}${path}"`);
    for (const tag of ["og:title", "og:description", "og:url", "og:image"]) {
      expect(html).toContain(`property="${tag}"`);
    }
    for (const tag of [
      "twitter:card",
      "twitter:title",
      "twitter:image",
      "description",
    ]) {
      expect(html).toContain(`name="${tag}"`);
    }
    expect(html).toContain('content="index, follow"');
    const blocks = [
      ...html.matchAll(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    for (const b of blocks) expect(() => JSON.parse(b[1] ?? "")).not.toThrow();
    expect(html).toContain("interactive-widget=resizes-content");
  });

  it("gives every page a different title and description", () => {
    const titles = pages.map(
      ([f]) => /<title>(.*?)<\/title>/.exec(read(f))?.[1],
    );
    const descs = pages.map(
      ([f]) => /name="description" content="(.*?)"/.exec(read(f))?.[1],
    );
    expect(new Set(titles).size).toBe(pages.length);
    expect(new Set(descs).size).toBe(pages.length);
  });

  it("has the web application on home and the questions on how to play", () => {
    expect(read("index.html")).toContain('"WebApplication"');
    expect(read("how-to-play/index.html")).toContain('"FAQPage"');
  });

  it("home is one screen: the web application data, no FAQ data and none of the long sections (UI v2 stage 2)", () => {
    const home = read("index.html");
    expect(home).not.toContain('"FAQPage"');
    // Failure path: the moved sections never come back to the home markup.
    for (const gone of [
      "What your signal can do",
      "One prompt, two routes",
      "Run recap",
      "hb-faq",
      'id="faq"',
      'id="hall-of-fame"',
      "fly-through",
    ])
      expect(home, gone).not.toContain(gone);
    // Without scripts the page still says what Hebbel is and links onward.
    expect(home).toContain("<noscript>");
    expect(home).toContain("<h1>Hebbel</h1>");
    expect(home).toContain('href="/hall-of-fame/"');
    expect(home).toContain('href="/how-to-play/"');
  });

  it("How to play carries the rules, the tier guide, the example, the recap and the FAQ", () => {
    const how = read("how-to-play/index.html");
    for (const part of [
      "One prompt, two routes",
      "What your signal can do",
      "Run recap",
      "What kind of trivia is Hebbel?",
      "Pinecone — Slop — +5 pts",
    ])
      expect(how, part).toContain(part);
    expect(how).not.toContain("fly-through");
  });

  it("the Hall of Fame has its own page with one h1, linked from the footer and the sitemap", () => {
    const hall = read("hall-of-fame/index.html");
    expect(hall.match(/<h1/g)?.length).toBe(1);
    expect(hall).toContain('id="hall-of-fame"');
    expect(hall).toContain("Public rankings are not available yet.");
    expect(read("sitemap.xml")).toContain(`<loc>${SITE}/hall-of-fame/</loc>`);
    for (const f of ["about/index.html", "how-to-play/index.html"])
      expect(read(f)).toContain('href="/hall-of-fame/">Hall of Fame</a>');
    // Failure path: a page that is not in the footer list is not linked.
    expect(read("about/index.html")).not.toContain('href="/nope/"');
  });

  it("covers the pronunciation on the about page", () => {
    expect(read("about/index.html")).toContain("How to say Hebbel");
  });

  it("keeps the play island on the home page", () => {
    expect(read("index.html")).toContain("astro-island");
  });

  it("writes sitemap.xml and robots.txt", () => {
    expect(read("sitemap.xml")).toContain(`<loc>${SITE}/about/</loc>`);
    expect(read("robots.txt")).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });

  it("renders the closed days' archive pages, never today's", () => {
    const index = read("archive/index.html");
    const today = todayId();
    // The closed days are listed; today is not (failure path: today requested
    // directly gets no page and no link).
    expect(index).not.toContain("No closed days yet");
    expect(index).not.toContain(`/archive/${today}/`);
    expect(existsSync(join(OUT, "indexable", "archive", today))).toBe(false);
    // Every built day page is a closed day and is linked from the index.
    const built = readdirSync(join(OUT, "indexable", "archive")).filter((n) =>
      /^\d{4}-\d{2}-\d{2}$/.test(n),
    );
    expect(built.length).toBeGreaterThan(0);
    for (const d of built) {
      expect(d < today, `${d} is not a closed day`).toBe(true);
      expect(index, d).toContain(`/archive/${d}/`);
    }
  });

  it("is noindex and disallowed by default", () => {
    const html = readFileSync(join(OUT, "private", "index.html"), "utf8");
    expect(html).toContain('content="noindex, nofollow"');
    expect(html).toContain("https://hebbel.invalid/");
    expect(readFileSync(join(OUT, "private", "robots.txt"), "utf8")).toContain(
      "Disallow: /",
    );
  });

  it("keeps the placeholder origin and noindex on every page without PUBLIC_SITE_URL", () => {
    for (const [file, path] of pages) {
      const html = readIn("private", file);
      expect(hasNoindex(html), file).toBe(true);
      expect(html, file).toContain(
        `<link rel="canonical" href="https://hebbel.invalid${path}"`,
      );
    }
    const robots = readIn("private", "robots.txt");
    expect(robots).toContain("Disallow: /");
    expect(robots).toContain("Sitemap: https://hebbel.invalid/sitemap.xml");
    expect(readIn("private", "sitemap.xml")).toContain(
      "<loc>https://hebbel.invalid/</loc>",
    );
  });

  it("a page missing the noindex meta fails the guard (failure path)", () => {
    const html = readIn("private", "index.html");
    expect(hasNoindex(html)).toBe(true);
    const planted = html.replace(
      'content="noindex, nofollow"',
      'content="index, follow"',
    );
    expect(hasNoindex(planted)).toBe(false);
    expect(hasNoindex(planted.replace(/<meta name="robots"[^>]*>/, ""))).toBe(
      false,
    );
  });

  it("the go-live build is noindex, nofollow on every page and uses the set origin", () => {
    for (const [file, path] of pages) {
      const html = readIn("production", file);
      expect(hasNoindex(html), file).toBe(true);
      expect(html, file).toContain(
        `<link rel="canonical" href="${PROD_SITE}${path}"`,
      );
      expect(html, file).toContain(
        `<meta property="og:url" content="${PROD_SITE}${path}"`,
      );
    }
  });

  it("the go-live build disallows robots and points the sitemap at the set origin", () => {
    const robots = readIn("production", "robots.txt");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Disallow: /");
    expect(robots).not.toContain("Allow: /");
    expect(robots).toContain(`Sitemap: ${PROD_SITE}/sitemap.xml`);
    const sitemap = readIn("production", "sitemap.xml");
    expect(sitemap).toContain(`<loc>${PROD_SITE}/</loc>`);
    expect(sitemap).toContain(`<loc>${PROD_SITE}/how-to-play/</loc>`);
    expect(sitemap).not.toContain("hebbel.invalid");
    for (const loc of [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)]) {
      expect(loc[1]?.startsWith(`${PROD_SITE}/`), loc[1]).toBe(true);
    }
  });

  it("the go-live build ships no demo module and no open day", () => {
    const files = allFiles(join(OUT, "production"));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toContain(DEMO_MARKER);
      expect(text, f).not.toContain(DEMO_LINE);
    }
    // The open day's identifying strings: its id and prompt texts. The archive may
    // show closed days (P2-49); the open day must appear nowhere, bundles included.
    const open = openDayIdentifiers();
    if (open.length === 0) {
      console.log("go-live scan: no open day published, nothing to scan");
      return;
    }
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const n of open) expect(text, `${f} leaks ${n}`).not.toContain(n);
    }
  });

  it("the go-live build output is the directory the production Worker serves (P1-113)", (ctx) => {
    const toml = readFileSync(join(ROOT, "app/api/wrangler.toml"), "utf8");
    const assetsDir = productionAssetsDirectory(toml);
    if (assetsDir === undefined) {
      // P1-113 adds the production block in a parallel task; until it is merged
      // there is nothing to compare. The skip is visible in the test output.
      ctx.skip();
    }
    // astro.config.mjs pins no outDir, so the runbook's step 8 command
    // (`npm run build -w @hebbel/web`) writes to <web>/dist, Astro's default.
    expect(readFileSync(join(WEB, "astro.config.mjs"), "utf8")).not.toMatch(
      /outDir/,
    );
    expect(resolve(join(ROOT, "app/api"), assetsDir ?? "")).toBe(
      join(WEB, "dist"),
    );
  });

  it("shows no open day answer in any built page, sitemap or robots file", () => {
    const answers = openAnswers();
    const files = textFiles(OUT);
    expect(files.length).toBeGreaterThan(10);
    if (answers.length === 0) {
      // Every published day has closed, so the archive may show all of them and
      // there is no open day to scan for. Reported, not silent.
      console.log("open-day leak scan: no open day published, nothing to scan");
      return;
    }
    expect(answers.length).toBeGreaterThan(5);
    for (const f of files) {
      expect(
        findLeaks(stripAllowlistedCopy(readFileSync(f, "utf8")), answers),
        f,
      ).toEqual([]);
    }
  });

  it("the leak check matches answers that end in symbols", () => {
    expect(findLeaks("<p>I like C++ a lot</p>", ["C++"])).toEqual(["C++"]);
    expect(findLeaks("<p>xC++</p>", ["C++"])).toEqual([]);
    expect(findLeaks("<p>abcd</p>", ["abc"])).toEqual([]);
  });

  it("the leak check does catch an answer (failure path)", () => {
    const answers = fixtureAnswers();
    expect(findLeaks(`<p>${answers[0]}</p>`, answers)).toContain(answers[0]);
  });

  it("the example-panel allowlist hides only the exact panel strings (failure path)", () => {
    const answers = fixtureAnswers();
    const page = `<li>Pinecone — Slop — +5 pts</li><li>Qdrant — Fine-tuned — +45 pts</li><p>Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion.</p>`;
    expect(findLeaks(stripAllowlistedCopy(page), answers)).toEqual([]);
    // A bare mention, a different answer on the same page, or a broken row
    // still trips the guard.
    expect(
      findLeaks(stripAllowlistedCopy("<p>Pinecone</p>"), answers),
    ).toContain("Pinecone");
    expect(
      findLeaks(
        stripAllowlistedCopy("<p>Milvus is on the same page</p>"),
        answers,
      ),
    ).toContain("Milvus");
    expect(
      findLeaks(
        stripAllowlistedCopy("<li>Pinecone — Slop — +6 pts</li>"),
        answers,
      ),
    ).toContain("Pinecone");
  });
});
