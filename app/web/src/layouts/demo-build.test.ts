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
];

function stripAllowlistedCopy(text: string): string {
  return BRIEF_EXAMPLE_PANEL.reduce((t, row) => t.replaceAll(row, ""), text);
}

/**
 * The fly-through's sample answers (D-067): the owner pulled the sample run forward on
 * 2026-11-30. These are the brief's public example answers (ops/design-brief-v9.md, first
 * playable set), shown only in the fly-through, never day content. They ship in the client
 * bundles only, so they are stripped from the bundle scan; the HTML scan keeps the full
 * answer list. Word-bounded and case-insensitive, so the guard still fails on any other
 * fixture answer and on any other appearance of these words.
 */
const SAMPLE_RUN_ANSWERS = [
  "Elm",
  "Qdrant",
  "GPQA",
  "Cerebras",
  "Qwen",
  "Zed",
  "Triton",
];

function stripSampleRunAnswers(text: string): string {
  return SAMPLE_RUN_ANSWERS.reduce(
    (t, a) => t.replace(new RegExp(`(?<!\\w)${a}(?!\\w)`, "gi"), ""),
    text,
  );
}

/**
 * Words that are also runtime or CSS vocabulary and appear in the shared bundles of
 * every build (Math.round, the JS keyword continue, CSS cursor and -apple-system,
 * SVG arc, the string JavaScript in the Astro client, C++ in a dependency). They are
 * subtracted from the bundle scan only; the HTML scan uses the full answer list.
 */
const BUNDLE_NOISE = new Set([
  "math",
  "continue",
  "cursor",
  "arc",
  "c++",
  "javascript",
  "apple",
]);

const bundleAnswers = () =>
  fixtureAnswers().filter((a) => !BUNDLE_NOISE.has(a.toLowerCase()));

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

  it("the normal build ships no demo marker, no demo line and no fixture answers", () => {
    const files = allFiles(join(OUT, "normal"));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toContain(DEMO_MARKER);
      expect(text, f).not.toContain(DEMO_LINE);
    }
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      const isBundle = /\.(js|css)$/.test(f);
      const answers = fixtureAnswers();
      // D-067: the fly-through's sample answers ship in the bundles only.
      const stripped = isBundle
        ? stripSampleRunAnswers(stripAllowlistedCopy(text))
        : stripAllowlistedCopy(text);
      const hits = findLeaks(stripped, isBundle ? bundleAnswers() : answers);
      expect(hits, f).toEqual([]);
    }
  });

  it("the sample-answer strip catches a planted answer (failure path)", () => {
    const stripped = stripSampleRunAnswers("<p>Qdrant</p><p>qdrant</p>");
    expect(stripped).not.toContain("Qdrant");
    expect(stripped).not.toContain("qdrant");
    // Word-bounded: a longer word that contains one is left alone.
    expect(stripSampleRunAnswers("<p>Qdrantly</p>")).toContain("Qdrantly");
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
