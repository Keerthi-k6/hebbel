/**
 * Leak check for the live web build (P2-02, D-029). The build:live script runs it
 * on the fresh dist folder, so a build that would ship private or dev-only material
 * fails before the Worker upload, and deploy:dry/deploy can never skip it.
 *
 * Usage (from app/web/):
 *   node --no-warnings --experimental-strip-types src/build/check-live-dist.ts dist
 *
 * No packages: node builtins only, run under --experimental-strip-types. Failures
 * name the file, the rule and the needle class, never the matched text (the text
 * itself could be the leak). The rules:
 *
 *   - dev hosts and flags: 127.0.0.1, localhost, JUDGE_MODE, dev-stub,
 *     local-dev-only-seed, .dev.vars
 *   - the static demo stand-in client and its bundled fixture day (marker strings
 *     of src/layouts/demo.ts and src/game/api/static-demo.ts)
 *   - the dev lab handle (__hebbelLab), and a dev/lab page that is more than the
 *     production stub (larger than 12 KB)
 *   - key-shaped strings: gsk_ followed by 20 or more characters
 *   - the bundled Worker content, plain, JSON-escaped or base64-encoded: the check
 *     decodes app/api/src/content/bundled.generated.ts (every day and fixture) and
 *     fails on a prompt id, an explanation, a source URL, or any listed answer or
 *     alias of 12 or more characters, except inside the allowlisted guide copy.
 *
 * P2-50: the check is archive-aware (ADR-014). The archive publishes the closed
 * days by design, so under dist/archive/ paths a string the closed days' own text
 * carries is allowed — the same word-wise subtraction the P2-49 build tests in
 * src/layouts/ use — and a demo marker those days already carry does not trip
 * there either. Everywhere else every rule stays fully on, and an open day's
 * strings (today or later) fail under archive/ paths too: the archive never
 * publishes them. The fixture day is demo data, never archive content, so its
 * strings stay needles everywhere.
 *
 * P2-51: under archive/ paths the plain needle forms match word-wise, not by
 * substring, so a closed page's own longer text (a source url the open day's
 * url is a prefix of, a word inside a longer word) cannot produce an open-day
 * hit; the encoded forms stay substring matches everywhere. Failures name the
 * day id the needle came from, so the next hit is diagnosable at a glance.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The generated Worker content, decoded by the bundled-content rule. */
const BUNDLED_SOURCE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "api",
  "src",
  "content",
  "bundled.generated.ts",
);

/** The dev lab page inside dist, and the size the production stub stays under. */
const LAB_PAGE = "dev/lab/index.html";
const LAB_PAGE_MAX_BYTES = 12 * 1024;

/** The lab test handle (app/web/src/lab/handle.ts), dev only (D-017). */
const LAB_HANDLE = "__hebbelLab";

/**
 * Marker strings of the static demo (P1-84): the stand-in client's storage-key
 * marker and demo line (src/layouts/demo.ts) and two strings of the fixture day
 * its client bundles. The same strings the build tests in src/layouts/ use.
 */
const DEMO_MARKERS = [
  "__HEBBEL_STATIC_DEMO__",
  "This is a demo with sample prompts. Your scores stay on this device.",
  "Name a programming language",
  "2026-12-01-1",
];

/**
 * Substring rules: the needle and the rule id reported for it. The needles are
 * dev-only vocabulary that must never reach a live build.
 */
const STRING_RULES: readonly { rule: string; needle: string }[] = [
  { rule: "loopback-address", needle: "127.0.0.1" },
  { rule: "localhost", needle: "localhost" },
  { rule: "judge-mode-flag", needle: "JUDGE_MODE" },
  { rule: "dev-stub", needle: "dev-stub" },
  { rule: "dev-seed", needle: "local-dev-only-seed" },
  { rule: "dev-vars-file", needle: ".dev.vars" },
  { rule: "lab-handle", needle: LAB_HANDLE },
];

/** A Groq key shape: gsk_ followed by 20 or more key characters. */
const KEY_SHAPE = /gsk_[A-Za-z0-9_-]{20,}/;

/**
 * The owner brief's example panel (ops/design-brief-v9.md, "How to play") is
 * permanent site copy on the guide page, and D-071 allowlists its exact strings.
 * The same list lives in src/layouts/demo-build.test.ts and seo-build.test.ts;
 * no shared export exists, so it is repeated here on purpose (P2-02 criterion 3).
 * Exact strings only: any other appearance of the words still fails.
 */
const GUIDE_PANEL_ALLOWLIST = [
  "Pinecone — Slop — +5 pts",
  "Qdrant — Fine-tuned — +45 pts",
  "Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion.",
];

/**
 * Why a matched needle failed, named in the report so the next failure is
 * diagnosable at a glance:
 *
 *   - closed-day overlap: the string is already public in the archive (a closed
 *     day's own text carries it), so the failure is about where it appeared —
 *     outside dist/archive/. Under archive/ paths a wider match than the
 *     published text is no failure at all: the page only carries its own
 *     published text, and the word-wise scan sees no standalone needle (P2-51).
 *   - open-day leak: no closed day carries the string, so it is unpublished
 *     content (today's or a future day's) and must not appear anywhere.
 *   - demo marker: the string is the demo stand-in's vocabulary, which no closed
 *     day carries; the demo client must never ship.
 */
export type NeedleClass =
  | "closed-day overlap"
  | "open-day leak"
  | "demo marker";

export interface LeakFailure {
  /** The file below dist, with forward slashes. */
  file: string;
  /** The rule id; the matched text is never included. */
  rule: string;
  /**
   * The needle class, for the two rules that know their needles' provenance
   * (bundled-content and static-demo-client). The dev strings, the key shape and
   * the lab size have no class: their rule name is the diagnosis.
   */
  needleClass?: NeedleClass;
  /**
   * The day id the matched needle was collected from (P2-51), for the
   * bundled-content rule: which day's prompt id, answer, explanation or source
   * url the string is. A needle several days share keeps the first day in
   * bundled order. The dev strings, the key shape, the lab size and the demo
   * markers have none.
   */
  needleDay?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Collects the leak needles of one decoded day: prompt ids, explanations, source
 * URLs, and every listed answer or alias of 12 or more characters. Narrowing by
 * hand: the check runs outside the workspace build, so it imports no schemas.
 * The day id rides along (P2-51) so a failure can name the day the needle came
 * from; a needle several days share keeps the first day in bundled order.
 */
function collectDayNeedles(
  day: unknown,
  out: Set<string>,
  dayOf: Map<string, string>,
): void {
  if (!isRecord(day) || !Array.isArray(day.prompts)) return;
  const dayId = typeof day.dayId === "string" ? day.dayId : "";
  const keep = (text: string): void => {
    out.add(text);
    if (dayId !== "" && !dayOf.has(text)) dayOf.set(text, dayId);
  };
  for (const prompt of day.prompts) {
    if (!isRecord(prompt)) continue;
    if (typeof prompt.id === "string") keep(prompt.id);
    if (typeof prompt.explanation === "string") keep(prompt.explanation);
    if (!Array.isArray(prompt.answers)) continue;
    for (const answer of prompt.answers) {
      if (!isRecord(answer)) continue;
      const texts = [answer.display, answer.id];
      if (Array.isArray(answer.aliases)) texts.push(...answer.aliases);
      for (const text of texts) {
        if (typeof text === "string" && text.length >= 12) keep(text);
      }
      if (!Array.isArray(answer.sources)) continue;
      for (const source of answer.sources) {
        if (isRecord(source) && typeof source.url === "string") {
          keep(source.url);
        }
      }
    }
  }
}

/** The base64 string literals of the generated Worker content. */
const B64_LITERAL = /"([A-Za-z0-9+/]{16,}={0,2})"/g;

/**
 * The plain needles of the generated Worker content, before the three search
 * forms are derived: the decoded payloads' strings (prompt ids, explanations,
 * answers, source urls) and the base64 payloads themselves. The split matters
 * for the archive allowance: only a payload's strings can be carried by the
 * closed days' text, and only they are worth the word-wise match — a whole-day
 * base64 blob is never part of it and is far too large to match with.
 */
export function bundledPlainNeedles(bundledText: string): {
  strings: string[];
  blobs: string[];
  /** A plain needle (string or payload blob) and the day id it came from. */
  dayOf: ReadonlyMap<string, string>;
} {
  const strings = new Set<string>();
  const blobs = new Set<string>();
  const dayOf = new Map<string, string>();
  for (const match of bundledText.matchAll(B64_LITERAL)) {
    const b64 = match[1] ?? "";
    let day: unknown;
    try {
      day = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
    } catch {
      continue;
    }
    blobs.add(b64);
    collectDayNeedles(day, strings, dayOf);
    const dayId =
      isRecord(day) && typeof day.dayId === "string" ? day.dayId : "";
    if (dayId !== "" && !dayOf.has(b64)) dayOf.set(b64, dayId);
  }
  return { strings: [...strings], blobs: [...blobs], dayOf };
}

/**
 * The three forms every needle is searched in: plain, JSON-escaped and (for
 * needles of 12 or more characters) base64-encoded, so a leak in any form fails.
 */
function needleForms(needle: string): string[] {
  const forms = [needle];
  const escaped = JSON.stringify(needle).slice(1, -1);
  if (escaped !== needle) forms.push(escaped);
  if (needle.length >= 12) {
    forms.push(Buffer.from(needle, "utf8").toString("base64"));
  }
  return forms;
}

/**
 * The needles for the bundled-content rule, derived from the text of
 * bundled.generated.ts: every base64 day and fixture is decoded, and each needle
 * is searched plain, JSON-escaped and (for needles of 12 or more characters)
 * base64-encoded, so a leak in any of the three forms fails.
 */
export function bundledLeakNeedles(bundledText: string): string[] {
  const { strings, blobs } = bundledPlainNeedles(bundledText);
  return [...new Set([...strings, ...blobs].flatMap(needleForms))];
}

/** Today as a day id in UTC: the convention the archive loader and the P2-49 build tests share. */
function todayId(): string {
  return new Date().toISOString().slice(0, 10);
}

/** A well-formed day id; anything else is never treated as a closed day. */
const DAY_ID = /^\d{4}-\d{2}-\d{2}$/;

/** The fixtures export ends the days section of the generated file. */
const FIXTURES_EXPORT = "BUNDLED_FIXTURES_B64";

/**
 * The decoded text of the bundled days strictly before today (UTC): the corpus
 * the archive publishes by design (ADR-014). Only the days section counts — the
 * fixtures are demo data the archive never ships — and only well-formed day ids,
 * so an unexpected payload cannot widen the allowance.
 */
export function closedDayCorpus(bundledText: string): string {
  const cut = bundledText.indexOf(FIXTURES_EXPORT);
  const section = cut === -1 ? bundledText : bundledText.slice(0, cut);
  const today = todayId();
  const texts: string[] = [];
  for (const match of section.matchAll(B64_LITERAL)) {
    let text: string;
    try {
      text = Buffer.from(match[1] ?? "", "base64").toString("utf8");
    } catch {
      continue;
    }
    let day: unknown;
    try {
      day = JSON.parse(text);
    } catch {
      continue;
    }
    const dayId =
      isRecord(day) && typeof day.dayId === "string" ? day.dayId : "";
    if (DAY_ID.test(dayId) && dayId < today) texts.push(text);
  }
  return texts.join("\n");
}

/**
 * Whether a text carries the needle as a word: the subtraction shape of the
 * P2-49 build tests. Lookarounds, not \b, so needles that start or end in
 * symbols match; case-insensitive like those tests. Used both for the closed
 * corpus subtraction and (P2-51) for the archive pages' own scan, so a needle
 * that only rides inside a longer word — a source url prefix, a plural — is no
 * hit there.
 */
function carriedBy(text: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<!\\w)${escaped}(?!\\w)`, "i").test(text);
}

/** Reads the generated Worker content; throws when it is missing. */
function readBundledText(): string {
  return readFileSync(BUNDLED_SOURCE, "utf8");
}

/** Reads and decodes the generated Worker content; throws when it is missing. */
export function loadBundledNeedles(): string[] {
  return bundledLeakNeedles(readBundledText());
}

/**
 * The failure lines: file, rule, needle class and day id, never the matched
 * text. The day id names which day the needle came from (P2-51), so the next
 * hit is diagnosable at a glance.
 */
export function formatFailures(failures: readonly LeakFailure[]): string[] {
  return failures.map((f) => {
    const detail = [
      f.needleClass,
      f.needleDay === undefined ? undefined : `day ${f.needleDay}`,
    ].filter((part) => part !== undefined);
    return detail.length > 0
      ? `${f.file}: ${f.rule} (${detail.join(", ")})`
      : `${f.file}: ${f.rule}`;
  });
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listFiles(path);
    return [path];
  });
}

/**
 * Runs every rule over the built site. Throws when dist is missing (the check
 * runs right after the build, so a missing folder is a build failure, not a
 * leak). Returns one failure per file and rule.
 *
 * The archive allowance (P2-50, P2-51): under archive/ paths the bundled-content
 * rule scans only the needles no closed day carries, and their plain forms match
 * word-wise, so a closed page's own longer text cannot produce an open-day hit;
 * the demo rule skips the markers the closed days' text carries. Everywhere else
 * the full sets apply, substring matches included.
 */
export function checkLiveDist(
  distDir: string,
  options: { bundledText?: string } = {},
): LeakFailure[] {
  const bundledText = options.bundledText ?? readBundledText();
  const { strings, blobs, dayOf } = bundledPlainNeedles(bundledText);
  const closedText = closedDayCorpus(bundledText);
  const all = [...new Set([...strings, ...blobs].flatMap(needleForms))];
  const carried = new Set<string>();
  for (const needle of strings) {
    if (!carriedBy(closedText, needle)) continue;
    for (const form of needleForms(needle)) carried.add(form);
  }
  const archiveOnly = all.filter((n) => !carried.has(n));
  // Every search form maps back to the day its needle came from (P2-51), so a
  // failure can name it; a needle several days share keeps the first day.
  const formToDay = new Map<string, string>();
  for (const [needle, dayId] of dayOf) {
    for (const form of needleForms(needle)) {
      if (!formToDay.has(form)) formToDay.set(form, dayId);
    }
  }
  // The plain string forms — the needles themselves, before the encoded
  // variants are derived. Under archive/ paths these match word-wise, not by
  // substring. The payload blobs stay substring matches everywhere: only a
  // payload's strings can be carried by the closed days' text, and a whole-day
  // blob is far too large to match with (the regex alone is too large).
  const plainForms = new Set(strings);
  const carriedMarkers = DEMO_MARKERS.filter((m) => carriedBy(closedText, m));
  const failures = new Map<string, LeakFailure>();
  const add = (
    file: string,
    rule: string,
    needleClass?: NeedleClass,
    needleDay?: string,
  ) => {
    failures.set(`${file}\u0000${rule}`, {
      file,
      rule,
      needleClass,
      needleDay,
    });
  };
  for (const path of listFiles(distDir)) {
    const file = relative(distDir, path).split("\\").join("/");
    const text = readFileSync(path, "utf8");
    for (const { rule, needle } of STRING_RULES) {
      if (text.includes(needle)) add(file, rule);
    }
    if (KEY_SHAPE.test(text)) add(file, "api-key-shape");
    // The archive publishes the closed days (ADR-014): a marker their text
    // already carries is legitimate archive wording there, nowhere else.
    const inArchive = file.startsWith("archive/");
    for (const marker of DEMO_MARKERS) {
      if (!text.includes(marker)) continue;
      if (inArchive && carriedMarkers.includes(marker)) continue;
      add(
        file,
        "static-demo-client",
        carriedBy(closedText, marker) ? "closed-day overlap" : "demo marker",
      );
    }
    // The guide-panel allowlist applies to the bundled content only: the panel is
    // site copy, while the dev strings above must fail wherever they appear.
    const stripped = GUIDE_PANEL_ALLOWLIST.reduce(
      (t, row) => t.replaceAll(row, ""),
      text,
    );
    for (const needle of inArchive ? archiveOnly : all) {
      // P2-51: under archive/ paths the plain form matches word-wise (the P2-49
      // shape), so a closed page's own longer text — a source url the open
      // day's url is a prefix of, a word inside a longer word — cannot produce
      // an open-day hit. The encoded forms stay substring matches everywhere.
      const hit =
        inArchive && plainForms.has(needle)
          ? carriedBy(stripped, needle)
          : stripped.includes(needle);
      if (!hit) continue;
      add(
        file,
        "bundled-content",
        carried.has(needle) ? "closed-day overlap" : "open-day leak",
        formToDay.get(needle),
      );
      break;
    }
    if (file === LAB_PAGE && statSync(path).size > LAB_PAGE_MAX_BYTES) {
      add(file, "lab-page-size");
    }
  }
  return [...failures.values()].sort((a, b) =>
    `${a.file}${a.rule}` < `${b.file}${b.rule}` ? -1 : 1,
  );
}

function main(argv: readonly string[]): number {
  const dist = argv[2];
  if (!dist) {
    console.error(
      "usage: node --no-warnings --experimental-strip-types src/build/check-live-dist.ts <dist>",
    );
    return 2;
  }
  let failures: LeakFailure[];
  try {
    failures = checkLiveDist(dist);
  } catch (error) {
    console.error(
      `check-live-dist: cannot check ${dist}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return 2;
  }
  if (failures.length > 0) {
    console.error(`check-live-dist: ${failures.length} leak(s) in ${dist}`);
    for (const line of formatFailures(failures)) console.error(`  ${line}`);
    console.error(
      "the live build must not ship dev or private content; fix the build input, not this check",
    );
    return 1;
  }
  console.log(`check-live-dist: ok (${dist})`);
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(main(process.argv));
}
