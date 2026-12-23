import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Font rules (D-073): one token carries the system monospace stack, every surface
 * inherits it, and no rule in app/web/src sets a sans-serif family. CSS-level
 * assertions in the game-css.test.ts style: the sources are the contract.
 */

const SRC = fileURLToPath(new URL("..", import.meta.url));

/** The one font token, as written in theme.css (whitespace normalised). */
const MONO_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Courier New", monospace';

const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const bare = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

/** All declaration blocks whose selector list contains the selector exactly. */
function blocks(sel: string, source: string): string[] {
  const out: string[] = [];
  for (const m of bare(source).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.trim());
    if (selectors.includes(sel)) out.push(m[2] ?? "");
  }
  return out;
}
const decl = (body: string, prop: string) =>
  body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`))?.[1]?.trim();
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Finds every font declaration in the source that sets a sans-serif family: the
 * font-family property, the font shorthand, the React style property and the
 * Tailwind font-sans class. Exported so the failure path can plant a rule.
 */
export function findSansSerifRules(source: string): string[] {
  const hits: string[] = [];
  const sansWord =
    /\b(?:sans-serif|system-ui|ui-sans-serif|helvetica|arial|roboto|segoe)\b/i;
  const text = bare(source);
  for (const m of text.matchAll(
    /(?:font-family|fontFamily|font)\s*:\s*([^;{}]+)/g,
  ))
    if (sansWord.test(m[1] ?? "")) hits.push(oneLine(m[0] ?? ""));
  for (const m of text.matchAll(
    /(?:className|class)=(?:"[^"]*"|'[^']*'|`[^`]*`)/g,
  )) {
    const cls = m[0] ?? "";
    if (/(?:^|[\s"'])font-sans(?:[\s"']|$)/.test(cls)) hits.push(oneLine(cls));
  }
  return hits;
}

/** Stylesheets and component sources the scan covers. */
const SCAN_EXTENSIONS = [".css", ".ts", ".tsx", ".astro"];
// Tests plant violations on purpose (the failure path below), so they stay out of the scan.
const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx)$/;

function scanTargets(): string[] {
  const files = readdirSync(SRC, {
    recursive: true,
  })
    .map((f) => String(f).replaceAll("\\", "/"))
    .filter(
      (f) =>
        SCAN_EXTENSIONS.some((ext) => f.endsWith(ext)) && !TEST_FILE.test(f),
    );
  expect(
    files.length,
    "the scan found no sources: the glob broke",
  ).toBeGreaterThan(10);
  return files;
}

describe("font token", () => {
  const theme = read("styles/theme.css");
  it("defines exactly one token with the system monospace stack", () => {
    const values = [...bare(theme).matchAll(/--font-hb-mono:\s*([^;]+);/g)].map(
      (m) => oneLine(m[1] ?? ""),
    );
    expect(values).toEqual([MONO_STACK]);
  });
  it("the body carries the token, so the landing and guide pages inherit it", () => {
    const body = blocks("body", read("styles/global.css")).join(";");
    expect(decl(body, "font-family")).toBe("var(--font-hb-mono)");
  });
  it("replaces Tailwind's sans stack, so its font names never ship in the CSS", () => {
    // The stack names "Helvetica Neue", which a typeface answer on a day can
    // match in the live-dist leak guard (2026-12-23). It is never rendered
    // (the body rule above), so --font-sans and the preflight fallback
    // --default-font-family are pointed at the one token instead. The second
    // needs "@theme inline": a plain @theme value leaves preflight's hardcoded
    // stack as the var() fallback.
    const css = bare(read("styles/global.css"));
    const valueIn = (head: string, prop: string) =>
      [...css.matchAll(new RegExp(`${head}\\s*\\{([^{}]*)\\}`, "g"))].flatMap(
        (m) =>
          [
            ...(m[1] ?? "").matchAll(new RegExp(`${prop}:\\s*([^;]+);`, "g")),
          ].map((v) => oneLine(v[1] ?? "")),
      );
    expect(valueIn("@theme", "--font-sans")).toEqual(["var(--font-hb-mono)"]);
    expect(valueIn("@theme inline", "--default-font-family")).toEqual([
      "var(--font-hb-mono, monospace)",
    ]);
  });
  it("the game island sets the same token on .hb-root", () => {
    const root = blocks(".hb-root", read("styles/game.css")).join(";");
    expect(decl(root, "font-family")).toBe("var(--font-hb-mono)");
  });
  it("buttons and the field inherit the token instead of restating a family", () => {
    const game = read("styles/game.css");
    for (const sel of [".hb-btn", ".hb-send", ".hb-cta", ".hb-field"])
      expect(decl(blocks(sel, game).join(";"), "font"), sel).toBe("inherit");
  });
  it("every font-family rule in the shipped stylesheets uses the token", () => {
    const cssFiles = scanTargets().filter((f) => f.endsWith(".css"));
    expect(cssFiles.length).toBeGreaterThan(2);
    for (const file of cssFiles)
      for (const m of bare(read(file)).matchAll(
        /(?<![\w-])font-family:\s*([^;{}]+)/g,
      ))
        expect(oneLine(m[1] ?? ""), `${file}: ${m[1]}`).toBe(
          "var(--font-hb-mono)",
        );
  });
});

describe("no sans-serif anywhere in app/web/src", () => {
  it("the scan of every stylesheet and component source comes back clean", () => {
    const failures: string[] = [];
    for (const file of scanTargets())
      for (const hit of findSansSerifRules(read(file)))
        failures.push(`${file}: ${hit}`);
    expect(failures).toEqual([]);
  });
  it("the scan flags a planted sans-serif rule (failure path)", () => {
    expect(
      findSansSerifRules(".lab-x { font-family: system-ui, sans-serif; }"),
    ).toEqual(["font-family: system-ui, sans-serif"]);
    expect(
      findSansSerifRules(".lab-y { font: 14px / 1.4 Helvetica, Arial; }"),
    ).toEqual(["font: 14px / 1.4 Helvetica, Arial"]);
    expect(
      findSansSerifRules('<div className="p-2 font-sans text-sm" />'),
    ).toEqual(['className="p-2 font-sans text-sm"']);
    expect(findSansSerifRules('<p class="font-sans leading-6" />')).toEqual([
      'class="font-sans leading-6"',
    ]);
  });
  it("the scan passes a monospace stack and a family-free rule", () => {
    expect(
      findSansSerifRules(
        ".hb-x { font-family: var(--font-hb-mono); font: inherit; }",
      ),
    ).toEqual([]);
  });
});
