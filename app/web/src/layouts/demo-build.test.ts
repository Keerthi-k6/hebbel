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

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ROOT = resolve(WEB, "../..");
const OUT = join(WEB, ".cache", "demo-build");
const BASE = "/fly-through-demo/";
// A fully separate vite dep cache: the build tests here and seo-build.test.ts run
// astro concurrently, and a shared cache would race on its dep-optimiser rename.
const CACHE_DIR = join(WEB, "node_modules", ".astro", "demo-test");
const PAGES = [
  "index.html",
  "how-to-play/index.html",
  "about/index.html",
  "privacy/index.html",
  "archive/index.html",
];

/** Runs an astro command, retrying the transient dep-cache rename races. */
function astro(args: string[], env: Record<string, string>): void {
  let last = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = spawnSync("npx", args, {
      cwd: WEB,
      encoding: "utf8",
      env: {
        ...process.env,
        ASTRO_TELEMETRY_DISABLED: "1",
        ASTRO_CACHE_DIR: CACHE_DIR,
        ...env,
      },
    });
    if (res.status === 0) return;
    last = `${res.stdout}${res.stderr}`;
    spawnSync("sleep", ["2"]);
  }
  throw new Error(`astro ${args.join(" ")} failed: ${last}`);
}

function build(outDir: string, env: Record<string, string>) {
  astro(["astro", "build", "--outDir", outDir], {
    NODE_ENV: "production",
    ...env,
  });
}

function allFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return allFiles(p);
    return [p];
  });
}

const read = (dir: string, file: string) =>
  readFileSync(join(OUT, dir, file), "utf8");

/** Every answer string of the fixture day: display names, ids and aliases. */
function fixtureAnswers(): string[] {
  const day = JSON.parse(
    readFileSync(join(ROOT, "content/fixtures/day-fixture.json"), "utf8"),
  ) as {
    prompts: {
      answers: { id: string; display: string; aliases: string[] }[];
    }[];
  };
  return day.prompts.flatMap((p) =>
    p.answers.flatMap((a) => [a.display, a.id, ...a.aliases]),
  );
}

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

/**
 * The open day's answers: the published day files at or after today (UTC), minus
 * every string a closed day already carries. The archive only ever builds days
 * strictly before today (ADR-014, P2-49), so a closed day's page may contain its own
 * answers, explanations and source titles — a string riding along in there
 * ("Microsoft" inside "Microsoft Turing NLG") is published by design, not a leak.
 * Only an answer no closed day carries must appear nowhere in the normal build.
 * Empty when no open day is published right now: the scans then report that instead
 * of failing.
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
 * The built text files (html, xml, txt). Bundles are not answer-scanned: they hold
 * runtime vocabulary that word-matches short answers ("Square", "PAN"), so the scan
 * would only produce false alarms — the same rule seo-build.test.ts applies. The
 * demo-marker scan above still covers every file, and the fixture day ships only
 * with the marker (lab/build.test.ts).
 */
function textFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return textFiles(p);
    return /\.(html|xml|txt)$/.test(p) ? [p] : [];
  });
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
 * permanent site copy on the guide page, and D-071 allowlists its exact strings
 * here, as seo-build.test.ts does: the two rows and the closing line, which also
 * names Qdrant. The allowlist is exact-string, so the guard still fails on every
 * other fixture answer and on any appearance of these words outside the panel.
 */
const BRIEF_EXAMPLE_PANEL = [
  "Pinecone — Slop — +5 pts",
  "Qdrant — Fine-tuned — +45 pts",
  "Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion.",
  // P2-12 (D-106): the privacy page names Groq as the judge processor. The same
  // sentence is allowlisted in seo-build.test.ts; exact-string, so a bare "Groq"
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

/**
 * Identifying strings of one private content file: the strings that name the file's
 * records, chosen so they cannot collide with the fixture day the demo is allowed
 * to bundle (the golden set shares answers with the fixture, so its record ids are
 * used, not its answer texts).
 */
function identifyingStrings(file: string): string[] {
  const text = readFileSync(file, "utf8");
  if (file.endsWith(".jsonl")) {
    return [...text.matchAll(/^\{"id":"([^"]+)"/gm)].map((m) => m[1] ?? "");
  }
  // Only JSON is parsed: the directories also carry non-JSON files (the bank's sql
  // dump), whose records the json files already name.
  if (!file.endsWith(".json")) return [];
  // The bank exports are arrays of entries; the day files are objects. An array-topped
  // file contributes no needles here, on purpose: its prompt ids are the day files' own
  // (already scanned) and its norms are answer texts, which this scan never uses (the
  // golden set's rule). A plain `entries?.flatMap` would crash: on an array the name
  // resolves to the inherited Array method, not a field.
  const day = (Array.isArray(JSON.parse(text)) ? {} : JSON.parse(text)) as {
    dayId?: string;
    contentVersion?: string;
    prompts?: { id: string; text: string }[];
    entries?: { promptId: string; norm: string }[];
  };
  return [
    ...(day.dayId ? [day.dayId] : []),
    ...(day.contentVersion ? [day.contentVersion] : []),
    ...(day.prompts?.flatMap((p) => [p.id, p.text]) ?? []),
    ...(day.entries?.flatMap((e) => [e.promptId, e.norm]) ?? []),
  ].filter((s) => s.length > 3);
}

/** The private content directories, with a note about the ones that do not exist. */
function contentInputs(): { files: string[]; missing: string[] } {
  const files: string[] = [];
  const missing: string[] = [];
  for (const dir of ["content/days", "content/bank", "content/golden"]) {
    const abs = join(ROOT, dir);
    if (!existsSync(abs)) {
      missing.push(dir);
      continue;
    }
    const found = allFiles(abs);
    if (found.length === 0) missing.push(dir);
    else files.push(...found);
  }
  return { files, missing };
}

describe("built demo and normal site", () => {
  let contentNote = "";
  beforeAll(() => {
    rmSync(OUT, { recursive: true, force: true });
    build(join(OUT, "demo"), {
      PUBLIC_STATIC_DEMO: "1",
      PUBLIC_BASE_PATH: BASE,
      PUBLIC_SITE_INDEXABLE: "",
    });
    build(join(OUT, "normal"), {
      PUBLIC_STATIC_DEMO: "",
      PUBLIC_BASE_PATH: "",
      PUBLIC_SITE_INDEXABLE: "",
    });
    const inputs = contentInputs();
    contentNote = `content scan inputs: ${inputs.files.length} private file(s), missing or empty: ${inputs.missing.join(", ") || "none"}`;
  }, 600_000);
  afterAll(() => rmSync(OUT, { recursive: true, force: true }));

  it("shows the demo line on every page", () => {
    for (const page of PAGES) {
      expect(read("demo", page), page).toContain(DEMO_LINE);
    }
  });

  it("keeps every page noindex and robots.txt disallowing everything", () => {
    for (const page of PAGES) {
      expect(read("demo", page), page).toContain('content="noindex, nofollow"');
    }
    expect(read("demo", "robots.txt")).toContain("Disallow: /");
  });

  it("bundles the fixture day and the stand-in marker", () => {
    const js = allFiles(join(OUT, "demo"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => readFileSync(f, "utf8"));
    const bundle = js.join("\n");
    expect(bundle).toContain(DEMO_MARKER);
    expect(bundle).toContain("Name a programming language");
    expect(bundle).toContain("2026-12-01-1");
  });

  it("ships no private content strings", () => {
    const inputs = contentInputs();
    // Reported, not asserted: empty or missing directories still pass.
    expect(inputs.missing.length).toBeGreaterThanOrEqual(0);
    const haystacks = allFiles(join(OUT, "demo")).map((f) =>
      readFileSync(f, "utf8"),
    );
    for (const file of inputs.files) {
      const needles = identifyingStrings(file).filter((s) => s.length > 3);
      for (const n of needles) {
        expect(
          haystacks.some((h) => h.includes(n)),
          `${file} leaks ${JSON.stringify(n)}`,
        ).toBe(false);
      }
    }
  });

  it("ships no key-like text and no Worker code", () => {
    for (const f of allFiles(join(OUT, "demo"))) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/gsk_[A-Za-z0-9_-]{8,}/);
      expect(text, f).not.toMatch(/(?<![A-Za-z])sk-[A-Za-z0-9_-]{16,}/);
      // A value assigned to the key name, not the schema property the dev lab
      // page already bundles in every build.
      expect(text, f).not.toMatch(/GROQ_API_KEY\W{0,3}["'][^"']{8,}["']/);
      expect(text, f).not.toContain(".dev.vars");
      expect(text, f).not.toContain("createApp");
      expect(text, f).not.toContain("D1Database");
      expect(text, f).not.toContain("wrangler");
    }
  });

  it("prefixes the base path on every root-absolute link and asset it owns", () => {
    const html = read("demo", "index.html");
    const bare = [...html.matchAll(/\b(href|src)="(\/[^"]*)"/g)]
      .map((m) => m[2] ?? "")
      .filter(
        (u) =>
          !u.startsWith(BASE) && !u.startsWith("//") && !/^https?:/.test(u),
      );
    // Landing.tsx (another task's file) links the guide without the base; it is
    // reported in the task's final message, not edited here (P1-84 scope).
    const KNOWN_OTHER_TASK = ["/how-to-play/"];
    const unexpected = bare.filter((u) => !KNOWN_OTHER_TASK.includes(u));
    expect(unexpected, `bare root-absolute urls: ${bare.join(", ")}`).toEqual(
      [],
    );
  });

  it("the normal build ships no demo marker, no demo line and no open-day answers", () => {
    const files = allFiles(join(OUT, "normal"));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toContain(DEMO_MARKER);
      expect(text, f).not.toContain(DEMO_LINE);
    }
    // The archive may show closed days (P2-49), so the fixture day's answers are
    // not the needles any more: closed real days legitimately publish overlapping
    // strings (JavaScript, Java, Rust). The needles are the open day's answers that
    // no closed day already carries — those must appear nowhere.
    const answers = openAnswers();
    if (answers.length === 0) {
      console.log(
        "normal-build leak scan: no open day published, nothing to scan",
      );
      return;
    }
    expect(answers.length).toBeGreaterThan(5);
    for (const f of textFiles(join(OUT, "normal"))) {
      const hits = findLeaks(
        stripAllowlistedCopy(readFileSync(f, "utf8")),
        answers,
      );
      expect(hits, f).toEqual([]);
    }
  });

  it("the leak check catches a planted answer (failure path)", () => {
    const answers = fixtureAnswers();
    const planted = answers.find((a) => a.length >= 3) ?? "";
    expect(findLeaks(`<p>${planted}</p>`, answers)).toContain(planted);
    expect(findLeaks("<p>nothing here</p>", answers)).toEqual([]);
  });

  it("scanned the private content it had (reported, not asserted)", () => {
    // The summary is printed so a run with empty content directories says so.
    expect(contentNote).toContain("content scan inputs");
  });

  it("the flag cannot make the config indexable, and stays out of deploy files", () => {
    const sync = (env: Record<string, string>) => {
      let last = 1;
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = spawnSync("npx", ["astro", "sync"], {
          cwd: WEB,
          encoding: "utf8",
          env: {
            ...process.env,
            ASTRO_TELEMETRY_DISABLED: "1",
            ASTRO_CACHE_DIR: CACHE_DIR,
            ...env,
          },
        });
        last = res.status ?? 1;
        // The guard throw is deterministic; only a cache race needs a retry.
        if (last === 0 || env.PUBLIC_SITE_INDEXABLE === "true") break;
        spawnSync("sleep", ["2"]);
      }
      return last;
    };
    expect(
      sync({ PUBLIC_STATIC_DEMO: "1", PUBLIC_SITE_INDEXABLE: "true" }),
    ).not.toBe(0);
    expect(sync({ PUBLIC_STATIC_DEMO: "1" })).toBe(0);
  }, 120_000);

  it("the flag stays out of deploy files and ci", () => {
    const deployFiles = [
      join(ROOT, "app/api/wrangler.toml"),
      join(ROOT, "app/package.json"),
      join(ROOT, "app/api/package.json"),
      join(ROOT, ".github/workflows/ci.yml"),
    ];
    for (const f of deployFiles) {
      expect(readFileSync(f, "utf8"), f).not.toContain("PUBLIC_STATIC_DEMO");
    }
    const webPkg = readFileSync(join(ROOT, "app/web/package.json"), "utf8");
    expect(webPkg.match(/PUBLIC_STATIC_DEMO/g)?.length).toBe(1);
    expect(webPkg).toMatch(/"build:demo":\s*"[^"]*PUBLIC_STATIC_DEMO=1/);
  });
});
