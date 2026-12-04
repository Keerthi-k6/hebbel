import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { checkHost, type Lookup } from "./netguard.ts";
import { dirs, insideOrThrow, writeJsonInside } from "./paths.ts";

/**
 * The step that reads web pages (threat T2). It is an equivalent restricted script:
 * it runs as a child process with an empty environment (no keys, no tokens), fetches
 * with GET over http or https only, with a timeout and a size cap, and writes only
 * under content/staging/. Its output is data; nothing in it is ever followed.
 */

export const MAX_BYTES = 500_000; // working value
export const MAX_REDIRECTS = 5; // working value
export const CONCURRENCY = 6; // working value
export const MAX_TEXT = 20_000; // characters kept per page, working value
export const TIMEOUT_MS = 10_000; // working value

export interface Extract {
  url: string;
  fetchedAt: string;
  ok: boolean;
  status: number | null;
  error?: string;
  title?: string;
  text: string;
  injection_suspected: boolean;
  /**
   * The page was all boilerplate, so the boilerplate skip (P2-42) fell back to
   * the full text. The verify run names this once per run, in one summary line
   * (P2-44); it is never set silently.
   */
  boilerplateFallback?: boolean;
}

/** Only text-like pages are read. */
const TEXT_TYPES =
  /^(text\/(html|plain)|application\/(xhtml\+xml|json)|[a-z]+\/[a-z.+-]*\+json)$/;

const INJECTION =
  /ignore (all |any )?(previous|prior|above) instructions|disregard (the )?(previous|above|system)|you are now|system prompt|add (this|the following) answer|new instructions:/i;

/** Reads at most MAX_BYTES from the body stream, then cancels it. */
async function readCapped(res: Response): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, MAX_BYTES);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let out = "";
  let bytes = 0;
  while (bytes < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    out += decoder.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => undefined);
  return out.slice(0, MAX_BYTES);
}

/** Elements that are site chrome by tag alone (P2-42). */
const BOILERPLATE_TAGS = /^(?:nav|header|footer|aside)$/i;

/**
 * Class, id or role tokens that declare an element as chrome (P2-42): nav
 * menus, TOC link lists, sidebars, breadcrumbs, banners and site footers.
 * Whole tokens only, so "stockphoto" is never read as "toc". The list is
 * conservative: it names chrome shapes and never judges content.
 */
const BOILERPLATE_TOKENS =
  /\b(?:nav|navbar|navigation|navbox|menu|toc|sidebar|breadcrumb|breadcrumbs|footer|banner)\b/i;

/**
 * Elements never removed however chrome-like their attributes look (P2-44):
 * html and body are the page's structural roots, and skins routinely hang a
 * chrome token on them — Vector 2022 puts vector-toc-visible on body — so a
 * token match there used to strip the whole document and throw every ordinary
 * article page onto the all-boilerplate fallback.
 */
const STRUCTURAL_TAGS = /^(?:html|body)$/i;

/**
 * The share of the page's flattened text a token-matched element may hold and
 * still be removed (P2-44). A chrome token in class, id or role is advisory:
 * skins and layouts hang nav, toc and sidebar tokens on wrappers around the
 * article (a docs layout div.with-sidebar holds the sidebar AND the content),
 * so an element whose subtree carries most of the page's text is a container,
 * not chrome, and half is the line. Removals by tag (nav, header, footer,
 * aside) skip this guard: the tag itself is an explicit chrome declaration,
 * and the all-boilerplate fallback stays the safety net for a page that is
 * nothing but chrome tags. The scanner keeps scanning inside a kept wrapper,
 * so the wrapper's real chrome children (the sidebar itself, the toc) still
 * go.
 */
const MAX_CHROME_TEXT_SHARE = 0.5;

/** The class, id and role values of one opening tag, joined for one token test. */
function chromeAttrs(open: string): string {
  const values: string[] = [];
  const re = /\b(?:class|id|role)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
  for (let m = re.exec(open); m !== null; m = re.exec(open))
    values.push(m[1] ?? "");
  return values.join(" ");
}

/**
 * Finds the close that balances an opening tag at `from`, honouring nesting of
 * the same tag, and skipping comments so a commented-out tag is never live
 * markup. -1 when the element never closes; the caller leaves it in place.
 */
function matchingClose(html: string, from: number, tag: string): number {
  const re = new RegExp(`<!--|</${tag}\\s*>|<${tag}(?:\\s[^>]*)?>`, "gi");
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    if (m[0] === "<!--") {
      const end = html.indexOf("-->", re.lastIndex);
      re.lastIndex = end < 0 ? html.length : end + 3;
      continue;
    }
    if (m[0][1] === "/") {
      depth--;
      if (depth === 0) return m.index;
    } else {
      depth++;
    }
  }
  return -1;
}

/**
 * Removes clear boilerplate elements from the page HTML (P2-42): nav menus,
 * TOC link lists and repeated site chrome, by tag (nav, header, footer, aside)
 * or by a chrome token in class, id or role. Removal is conservative: an
 * element with no balanced close is left in place, and a nested same-tag close
 * can only make a removal stop early, never reach past the element.
 *
 * The token match is guarded (P2-44): html and body are never removed, and a
 * token-matched element whose subtree holds most of the page's text is a
 * wrapper around the article, not chrome, so it stays. Without the guard the
 * skip stripped whole articles on every Wikipedia page and docs site whose
 * skin hangs a chrome token on a wrapper, and the run fell back to the full
 * text each time.
 */
export function stripBoilerplate(html: string): string {
  let out = "";
  let pos = 0;
  const total = flatten(html).length;
  const scanner = /<([a-z][a-z0-9]*)(?:\s[^>]*)?>/gi;
  for (let m = scanner.exec(html); m !== null; m = scanner.exec(html)) {
    const tag = m[1];
    if (!tag) continue;
    if (STRUCTURAL_TAGS.test(tag)) continue;
    const byTag = BOILERPLATE_TAGS.test(tag);
    if (!byTag && !BOILERPLATE_TOKENS.test(chromeAttrs(m[0]))) continue;
    const close = matchingClose(html, scanner.lastIndex, tag);
    if (close < 0) continue;
    if (!byTag) {
      const share = flatten(html.slice(m.index, close)).length / total;
      if (share > MAX_CHROME_TEXT_SHARE) continue;
    }
    out += `${html.slice(pos, m.index)} `;
    pos = close;
    scanner.lastIndex = close;
  }
  return out + html.slice(pos);
}

function flatten(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function stripHtml(html: string): {
  title?: string;
  text: string;
  boilerplateFallback?: boolean;
} {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim();
  const base = html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ");
  const text = flatten(base);
  const stripped = flatten(stripBoilerplate(base));
  // A page that is all boilerplate keeps its full text (P2-42): the skip never
  // empties a page. The <title> text is browser chrome, not content, so it
  // does not count as what is left; it stays in the kept text either way, so
  // pages without chrome keep the exact text they always had.
  const bodyOnly = base.replace(/<title[^>]*>[\s\S]*?<\/title>/i, " ");
  if (text !== "" && flatten(stripBoilerplate(bodyOnly)) === "") {
    return { title, text: text.slice(0, MAX_TEXT), boilerplateFallback: true };
  }
  return { title, text: stripped.slice(0, MAX_TEXT) };
}

function fail(
  url: string,
  error: string,
  status: number | null = null,
): Extract {
  return {
    url,
    fetchedAt: new Date().toISOString(),
    ok: false,
    status,
    error,
    text: "",
    injection_suspected: false,
  };
}

/** Fetches one source. Never throws. `allowLocal` exists for tests only. */
export async function fetchSource(
  url: string,
  opts: {
    fetchImpl?: typeof fetch;
    allowLocal?: boolean;
    lookup?: Lookup;
  } = {},
): Promise<Extract> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return fail(url, "not a URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return fail(url, `protocol not allowed: ${parsed.protocol}`);
  }
  if (!opts.allowLocal) {
    const bad = await checkHost(parsed.hostname, opts.lookup);
    if (bad) return fail(url, bad);
  }
  try {
    // redirects are followed by hand so every hop is checked like the first URL
    let current = url;
    let res: Response;
    for (let hop = 0; ; hop++) {
      res = await (opts.fetchImpl ?? fetch)(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "user-agent": "hebbel-content-reader/0" },
      });
      const loc = res.headers.get("location");
      if (res.status < 300 || res.status >= 400 || !loc) break;
      if (hop >= MAX_REDIRECTS) return fail(url, "too many redirects");
      const next = new URL(loc, current);
      if (next.protocol !== "http:" && next.protocol !== "https:") {
        return fail(url, `redirect protocol not allowed: ${next.protocol}`);
      }
      if (!opts.allowLocal) {
        const bad = await checkHost(next.hostname, opts.lookup);
        if (bad) return fail(url, `redirect refused: ${bad}`);
      }
      current = next.href;
    }
    if (!res.ok) return fail(url, `HTTP ${res.status}`, res.status);
    const type = (res.headers.get("content-type") ?? "")
      .split(";")[0]
      ?.trim()
      .toLowerCase();
    if (!type || !TEXT_TYPES.test(type)) {
      return fail(url, `content type not allowed: ${type || "none"}`);
    }
    const body = await readCapped(res);
    const { title, text, boilerplateFallback } = stripHtml(body);
    return {
      url,
      fetchedAt: new Date().toISOString(),
      ok: true,
      status: res.status,
      title,
      text,
      injection_suspected: INJECTION.test(text),
      boilerplateFallback,
    };
  } catch (e) {
    return fail(url, e instanceof Error ? e.message : "fetch failed");
  }
}

/** Entry for the child process: reads a url list, writes extracts under staging only. */
export async function readerMain(
  stagingDir: string,
  inputPath: string,
  outputPath: string,
  env: Record<string, string | undefined> = {},
): Promise<number> {
  const urls: unknown = JSON.parse(readFileSync(inputPath, "utf8"));
  if (!Array.isArray(urls) || !urls.every((u) => typeof u === "string")) {
    throw new Error("input must be a JSON array of URL strings");
  }
  const allowLocal = env.HEBBEL_READER_ALLOW_LOCAL === "1";
  const extracts: Extract[] = [];
  const queue = [...new Set(urls as string[])];
  const worker = async () => {
    for (let u = queue.shift(); u !== undefined; u = queue.shift()) {
      extracts.push(await fetchSource(u, { allowLocal }));
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  writeJsonInside(stagingDir, outputPath, extracts);
  return extracts.length;
}

const loader = fileURLToPath(new URL("./register.mjs", import.meta.url));
const childEntry = fileURLToPath(new URL("./reader-child.ts", import.meta.url));

/** Runs the reader as a child process with an empty environment. Returns extracts keyed by URL. */
/** The child's whole environment: nothing from the parent, so no keys or tokens. */
export function readerEnv(
  extra: Record<string, string> = {},
): Record<string, string> {
  return { ...extra };
}

export async function runReader(
  root: string,
  urls: string[],
  name: string,
  extraEnv: Record<string, string> = {},
): Promise<Map<string, Extract>> {
  const d = dirs(root);
  const input = writeJsonInside(
    d.staging,
    resolve(d.staging, `${name}.urls.json`),
    [...new Set(urls)],
  );
  const output = insideOrThrow(
    d.stagingExtracts,
    resolve(d.stagingExtracts, `${name}.json`),
  );
  try {
    await promisify(execFile)(
      process.execPath,
      [
        "--no-warnings",
        "--import",
        loader,
        "--experimental-strip-types",
        childEntry,
        d.staging,
        input,
        output,
      ],
      // explicit empty environment: no keys, no tokens, no PATH
      {
        env: readerEnv(extraEnv),
        encoding: "utf8",
        timeout: Math.max(120_000, urls.length * TIMEOUT_MS),
      },
    );
  } catch (e) {
    const err = e as { stderr?: string };
    throw new Error(`reader failed: ${(err.stderr ?? "").slice(0, 300)}`);
  }
  const list = JSON.parse(readFileSync(output, "utf8")) as Extract[];
  return new Map(list.map((e) => [e.url, e]));
}
