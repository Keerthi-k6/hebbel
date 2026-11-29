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

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = join(WEB, ".cache", "seo-build");
const SITE = "https://example.test";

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

const read = (p: string) => readFileSync(join(OUT, "indexable", p), "utf8");

/** Every answer string of the open fixture day: display names, ids and aliases. */
function openAnswers(): string[] {
  const day = JSON.parse(
    readFileSync(join(WEB, "../../content/fixtures/day-fixture.json"), "utf8"),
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
  }, 300_000);
  afterAll(() => rmSync(OUT, { recursive: true, force: true }));

  const pages: [string, string][] = [
    ["index.html", "/"],
    ["how-to-play/index.html", "/how-to-play/"],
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

  it("renders no archive day page while no day is closed", () => {
    expect(existsSync(join(OUT, "indexable", "archive", "2026-12-01"))).toBe(
      false,
    );
    expect(read("archive/index.html")).toContain("No closed days yet");
  });

  it("is noindex and disallowed by default", () => {
    const html = readFileSync(join(OUT, "private", "index.html"), "utf8");
    expect(html).toContain('content="noindex, nofollow"');
    expect(html).toContain("https://hebbel.invalid/");
    expect(readFileSync(join(OUT, "private", "robots.txt"), "utf8")).toContain(
      "Disallow: /",
    );
  });

  it("shows no open day answer in any built page, sitemap or robots file", () => {
    const answers = openAnswers();
    expect(answers.length).toBeGreaterThan(5);
    const files = textFiles(OUT);
    expect(files.length).toBeGreaterThan(10);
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
    const answers = openAnswers();
    expect(findLeaks(`<p>${answers[0]}</p>`, answers)).toContain(answers[0]);
  });

  it("the example-panel allowlist hides only the exact panel strings (failure path)", () => {
    const answers = openAnswers();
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
