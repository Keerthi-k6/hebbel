import {
  absoluteUrl,
  isIndexable,
  readSiteEnv,
  type SiteEnv,
} from "../layouts/site";

/** Private by default: everything is disallowed until the owner sets PUBLIC_SITE_INDEXABLE=true. */
export function buildRobots(env: SiteEnv): string {
  const rules = isIndexable(env) ? "Allow: /" : "Disallow: /";
  return `User-agent: *\n${rules}\n\nSitemap: ${absoluteUrl(env, "/sitemap.xml")}\n`;
}

export function GET() {
  return new Response(buildRobots(readSiteEnv(import.meta.env)), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
