import { describe, expect, it } from "vitest";
import { createOgApp, type EdgeCache, OG_CACHE_CONTROL } from "./handler";
import { parseEpoch, parseTiers, renderStripSvg } from "./strip";

const T = "hall,slop,baseline,fine,emergent,frontier,none";

function fakeCache() {
  const store = new Map<string, Response>();
  let puts = 0;
  const cache: EdgeCache = {
    match: async (r) => store.get(r.url)?.clone(),
    put: async (r, res) => {
      puts++;
      store.set(r.url, res);
    },
  };
  return { cache, puts: () => puts };
}

describe("og strip", () => {
  it("renders seven squares with tier colours and the number", () => {
    const svg = renderStripSvg({ epoch: 12, tiers: parseTiers(T) ?? [] });
    expect(svg).toContain("HEBBEL #12");
    expect(svg.match(/y="270"/g)).toHaveLength(7);
    expect(svg).toContain("#e5484d");
    expect(svg).toContain("#2a3140");
  });

  it("rejects free text, wrong length and unknown tiers", () => {
    expect(parseTiers("a,b,c,d,e,f,g")).toBeNull();
    expect(parseTiers("hall,slop")).toBeNull();
    expect(parseTiers(undefined)).toBeNull();
    expect(parseEpoch("0")).toBeNull();
    expect(parseEpoch("12abc")).toBeNull();
    expect(parseEpoch("<script>")).toBeNull();
  });

  it("serves a cacheable image and answers the second request from the cache", async () => {
    const { cache, puts } = fakeCache();
    const app = createOgApp(() => cache);
    const url = `http://x/og/strip.svg?t=${T}&n=3`;
    const first = await app.request(url);
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toContain("image/svg+xml");
    expect(first.headers.get("cache-control")).toBe(OG_CACHE_CONTROL);
    const second = await app.request(url);
    expect(await second.text()).toBe(await first.text());
    expect(puts()).toBe(1);
  });

  it("shares one cache entry across extra and reordered params", async () => {
    const { cache, puts } = fakeCache();
    const app = createOgApp(() => cache);
    await app.request(`http://x/og/strip.svg?t=${T}&n=3`);
    await app.request(`http://x/og/strip.svg?n=3&utm=a&t=${T}`);
    await app.request(`http://x/og/strip.svg?t=${T}&n=03&x=1`);
    expect(puts()).toBe(1);
  });

  it("returns 400 for bad input and never caches it", async () => {
    const { cache, puts } = fakeCache();
    const app = createOgApp(() => cache);
    const res = await app.request("http://x/og/strip.svg?t=python,js&n=1");
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(puts()).toBe(0);
  });
});
