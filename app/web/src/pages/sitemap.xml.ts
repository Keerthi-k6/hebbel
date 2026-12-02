import { absoluteUrl, readSiteEnv, type SiteEnv } from "../layouts/site";
import { loadClosedDays } from "./_archive";
import { STATIC_PAGES } from "./_pages";

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildSitemap(
  env: SiteEnv,
  closedDayIds: readonly string[],
): string {
  const paths = [
    ...STATIC_PAGES.map((p) => p.path),
    ...closedDayIds.map((id) => `/archive/${id}/`),
  ];
  const urls = paths
    .map((p) => `  <url><loc>${escapeXml(absoluteUrl(env, p))}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function GET() {
  const env = readSiteEnv(import.meta.env);
  const body = buildSitemap(
    env,
    loadClosedDays().map((d) => d.dayId),
  );
  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
