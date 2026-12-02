import { Hono } from "hono";
import { parseEpoch, parseTiers, renderStripSvg } from "./strip";

export const OG_STRIP_PATH = "/og/strip.svg";
/** Images are pure functions of the query, so they can be cached for a long time. */
export const OG_CACHE_CONTROL =
  "public, max-age=86400, s-maxage=604800, immutable";

/** The minimal slice of the Workers Cache API used here, so tests can pass a fake. */
export interface EdgeCache {
  match(req: Request): Promise<Response | undefined>;
  put(req: Request, res: Response): Promise<void>;
}

function defaultCache(): EdgeCache | null {
  const c = (globalThis as { caches?: { default?: EdgeCache } }).caches;
  return c?.default ?? null;
}

/**
 * Share and challenge preview images. Mount it with `app.route("/", createOgApp())`.
 * GET /og/strip.svg?t=hall,slop,baseline,fine,emergent,frontier,none&n=12
 */
export function createOgApp(cache: () => EdgeCache | null = defaultCache) {
  const app = new Hono();
  app.get(OG_STRIP_PATH, async (c) => {
    const tiers = parseTiers(c.req.query("t"));
    const epoch = parseEpoch(c.req.query("n"));
    if (!tiers || epoch === null) {
      return c.json({ error: "bad_request" }, 400, {
        "Cache-Control": "no-store",
      });
    }
    // Key on the validated values only, so extra or reordered params share one entry.
    const key = new Request(
      `${new URL(c.req.url).origin}${OG_STRIP_PATH}?t=${tiers
        .map((t) => t ?? "none")
        .join(",")}&n=${epoch}`,
    );
    const store = cache();
    if (store) {
      const hit = await store.match(key);
      if (hit) return hit;
    }
    const res = new Response(renderStripSvg({ epoch, tiers }), {
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": OG_CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff",
      },
    });
    if (store) await store.put(key, res.clone());
    return res;
  });
  return app;
}
