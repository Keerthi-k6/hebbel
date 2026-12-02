import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  type ArchiveDay,
  safeSourceUrl,
  selectClosedDays,
} from "../pages/_archive";
import { buildRobots } from "../pages/robots.txt";
import { buildSitemap, escapeXml } from "../pages/sitemap.xml";
import {
  absoluteUrl,
  faqLd,
  HOME_LINK_LABEL,
  HOW_TO_PLAY_EXAMPLE,
  HOW_TO_PLAY_FAQ,
  HOW_TO_PLAY_INTRO,
  HOW_TO_PLAY_STEPS,
  homeHref,
  isIndexable,
  PLACEHOLDER_SITE_URL,
  readSiteEnv,
  serializeLd,
  siteUrl,
} from "./site";

describe("site url", () => {
  it("falls back to the placeholder for missing or bad values", () => {
    for (const v of [
      undefined,
      "",
      "not a url",
      "javascript:alert(1)",
      "ftp://x.test",
    ]) {
      expect(siteUrl({ PUBLIC_SITE_URL: v })).toBe(PLACEHOLDER_SITE_URL);
    }
  });
  it("keeps only the origin of a real value", () => {
    expect(siteUrl({ PUBLIC_SITE_URL: "https://example.test/path/" })).toBe(
      "https://example.test",
    );
    expect(
      absoluteUrl({ PUBLIC_SITE_URL: "https://example.test" }, "about/"),
    ).toBe("https://example.test/about/");
  });
  it("is private unless the owner opts in", () => {
    expect(isIndexable({})).toBe(false);
    expect(isIndexable({ PUBLIC_SITE_INDEXABLE: "yes" })).toBe(false);
    expect(isIndexable({ PUBLIC_SITE_INDEXABLE: "true" })).toBe(true);
    expect(readSiteEnv({ PUBLIC_SITE_URL: 5 }).PUBLIC_SITE_URL).toBeUndefined();
  });
});

describe("robots and sitemap", () => {
  it("disallows everything by default and points at the sitemap", () => {
    const r = buildRobots({});
    expect(r).toContain("Disallow: /");
    expect(r).toContain(`Sitemap: ${PLACEHOLDER_SITE_URL}/sitemap.xml`);
    expect(buildRobots({ PUBLIC_SITE_INDEXABLE: "true" })).toContain(
      "Allow: /",
    );
  });
  it("lists static pages and closed days only, with escaped urls", () => {
    const xml = buildSitemap({ PUBLIC_SITE_URL: "https://example.test" }, [
      "2026-12-01",
    ]);
    expect(xml).toContain("<loc>https://example.test/</loc>");
    expect(xml).toContain("<loc>https://example.test/how-to-play/</loc>");
    expect(xml).toContain(
      "<loc>https://example.test/archive/2026-12-01/</loc>",
    );
    expect(escapeXml('a&b<"')).toBe("a&amp;b&lt;&quot;");
  });
});

describe("json-ld", () => {
  it("builds one question per faq entry", () => {
    const ld = faqLd(HOW_TO_PLAY_FAQ) as { mainEntity: unknown[] };
    expect(ld.mainEntity).toHaveLength(HOW_TO_PLAY_FAQ.length);
  });
  it("cannot close the script tag", () => {
    expect(serializeLd({ a: "</script><b>" })).not.toContain("<");
  });
});

describe("how to play copy", () => {
  it("carries the brief's intro line and the three steps verbatim", () => {
    expect(HOW_TO_PLAY_INTRO).toBe(
      "Find a right answer. Then think of a rarer one.",
    );
    expect([...HOW_TO_PLAY_STEPS]).toEqual([
      "Read an open-ended prompt about AI or computing. You have 25 seconds.",
      "Type one answer that fits. A common answer still scores. A good deep cut scores more.",
      "Follow your signal. The pixel gets brighter and the route it learned stays lit.",
    ]);
  });

  it("carries the example panel verbatim", () => {
    expect(HOW_TO_PLAY_EXAMPLE.title).toBe("One prompt, two routes");
    expect(HOW_TO_PLAY_EXAMPLE.prompt).toBe("Name a vector database.");
    expect([...HOW_TO_PLAY_EXAMPLE.rows]).toEqual([
      "Pinecone — Slop — +5 pts",
      "Qdrant — Fine-tuned — +45 pts",
    ]);
    expect(HOW_TO_PLAY_EXAMPLE.closing).toBe(
      "Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion.",
    );
  });

  it("holds the eight brief questions in the brief's order", () => {
    expect(HOW_TO_PLAY_FAQ.map((f) => f.question)).toEqual([
      "What kind of trivia is Hebbel?",
      "How does rarity work?",
      "What am I seeing in the tunnel?",
      "Why Hebbel? What is the pixel learning?",
      "What can I share after a run?",
      "How can I play with friends?",
      "How do I get into the Hall of Fame?",
      "Can I play without the tunnel?",
    ]);
  });

  it("no FAQ question or answer mentions the removed fly-through or sample run (D-119)", () => {
    for (const f of HOW_TO_PLAY_FAQ)
      expect(`${f.question} ${f.answer}`, f.question).not.toMatch(
        /sample run|fly-through|flythrough/i,
      );
    // The guard itself notices the old sentence (failure path).
    expect("A sample run doesn’t count.").toMatch(/sample run/i);
  });

  it("answers every question and pins the rarity answer to the score model", () => {
    for (const f of HOW_TO_PLAY_FAQ) {
      expect(f.answer.length, f.question).toBeGreaterThan(20);
    }
    const rarity = HOW_TO_PLAY_FAQ.find(
      (f) => f.question === "How does rarity work?",
    );
    expect(rarity?.answer).toContain(
      "Slop earns 5, Baseline 20, Fine-tuned 45, Emergent 70, and Frontier 100.",
    );
  });

  it("keeps the old billions framing out of the copy", () => {
    const all = [
      HOW_TO_PLAY_INTRO,
      ...HOW_TO_PLAY_STEPS,
      HOW_TO_PLAY_EXAMPLE.prompt,
      ...HOW_TO_PLAY_EXAMPLE.rows,
      HOW_TO_PLAY_EXAMPLE.closing,
      ...HOW_TO_PLAY_FAQ.flatMap((f) => [f.question, f.answer]),
    ];
    expect(all.join(" ").toLowerCase()).not.toContain("billion");
  });

  it("serialises the same list the page renders", () => {
    const ld = faqLd(HOW_TO_PLAY_FAQ) as {
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    expect(ld.mainEntity).toEqual(
      HOW_TO_PLAY_FAQ.map((f) => ({
        "@type": "Question",
        name: f.question,
        acceptedAnswer: { "@type": "Answer", text: f.answer },
      })),
    );
    const serialised = serializeLd(faqLd(HOW_TO_PLAY_FAQ));
    for (const f of HOW_TO_PLAY_FAQ) {
      expect(serialised).toContain(serializeLd({ s: f.question }).slice(6, -2));
      expect(serialised).toContain(serializeLd({ s: f.answer }).slice(6, -2));
    }
  });

  it("notices when the page list and the JSON-LD list drift apart (failure path)", () => {
    const drifted: typeof HOW_TO_PLAY_FAQ = HOW_TO_PLAY_FAQ.map((f, i) =>
      i === 0 ? { ...f, answer: "drifted copy" } : f,
    );
    expect(serializeLd(faqLd(drifted))).not.toBe(
      serializeLd(faqLd(HOW_TO_PLAY_FAQ)),
    );
  });

  it("renders the page from the shared copy, with no fly-through action", () => {
    const src = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../pages/how-to-play.astro",
      ),
      "utf8",
    );
    for (const name of [
      "HOW_TO_PLAY_INTRO",
      "HOW_TO_PLAY_STEPS",
      "HOW_TO_PLAY_EXAMPLE",
      "HOW_TO_PLAY_FAQ",
      "faqLd(",
    ]) {
      expect(src).toContain(name);
    }
    expect(src).not.toContain("Watch the fly-through");
    expect(src).not.toContain("btnWatch");
  });
});

describe("archive selection", () => {
  const day = (dayId: string): ArchiveDay => ({
    dayId,
    number: 1,
    prompts: [],
  });
  it("keeps closed days only, newest first", () => {
    const out = selectClosedDays(
      [day("2026-12-01"), day("2026-12-03"), day("2026-12-02")],
      "2026-12-03",
    );
    expect(out.map((d) => d.dayId)).toEqual(["2026-12-02", "2026-12-01"]);
  });
  it("drops an open day and bad ids, and returns nothing for a bad today", () => {
    expect(
      selectClosedDays(
        [day("2026-12-03"), day("2026-12-09"), day("bad")],
        "2026-12-03",
      ),
    ).toEqual([]);
    expect(selectClosedDays([day("2026-12-01")], "nope")).toEqual([]);
  });
  it("renders only http and https sources", () => {
    expect(safeSourceUrl("javascript:alert(1)")).toBeNull();
    expect(safeSourceUrl("https://python.org")).toBe("https://python.org/");
  });
});

describe("the Home link on the reading pages (D-094, UI v2 stage 5)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const page = (rel: string) => readFileSync(resolve(here, rel), "utf8");
  const PAGES = [
    "../pages/how-to-play.astro",
    "../pages/about.astro",
    "../pages/privacy.astro",
    "../pages/hall-of-fame.astro",
    "../pages/archive/index.astro",
    "../pages/archive/[day].astro",
  ];

  it("points at the home page, base-path aware", () => {
    expect(homeHref({})).toBe("/");
    expect(homeHref({ PUBLIC_BASE_PATH: "fly-through-demo" })).toBe(
      "/fly-through-demo/",
    );
    expect(homeHref({ PUBLIC_BASE_PATH: "/demo/" })).toBe("/demo/");
  });

  it("the label is Home, the same word as the game screens", () => {
    expect(HOME_LINK_LABEL).toBe("Home");
  });

  it("every reading page sits in the one shell, which draws the bar and the Home link", () => {
    for (const rel of PAGES) {
      expect(page(rel), rel).toContain("<SiteCopy");
    }
    const shell = page("./SiteCopy.astro");
    expect(shell).toContain("<PageBar");
    expect(shell).toContain("HOME_LINK_LABEL");
    expect(shell).toContain('class="hb-pagecrumbs"');
    expect(shell).toContain('class="hb-root hb-page"');
  });

  it("no page keeps the old Back to title or Back to the archive link (failure path)", () => {
    for (const rel of [...PAGES, "./SiteCopy.astro"]) {
      const src = page(rel);
      expect(src, rel).not.toContain("Back to title");
      expect(src, rel).not.toContain("BACK_TO_TITLE");
      expect(src, rel).not.toContain("Back to the archive");
      expect(src, rel).not.toContain("site-backlink");
    }
  });

  it("the archive day page adds an Archive link next to Home", () => {
    expect(page("../pages/archive/[day].astro")).toContain("up={{");
  });
});
