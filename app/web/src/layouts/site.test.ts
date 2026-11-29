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
  HOW_TO_PLAY_FAQ,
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
