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

export function stripHtml(html: string): { title?: string; text: string } {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim();
  const text = html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  return { title, text: text.slice(0, MAX_TEXT) };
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
    const { title, text } = stripHtml(body);
    return {
      url,
      fetchedAt: new Date().toISOString(),
      ok: true,
      status: res.status,
      title,
      text,
      injection_suspected: INJECTION.test(text),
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
