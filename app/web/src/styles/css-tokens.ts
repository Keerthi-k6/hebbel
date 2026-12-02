import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Test helper for the css-level layout tests (UI v2 stage 1): reads the custom properties
 * declared in theme.css and tokens.css and resolves var() and env() inside a length, so a
 * test can evaluate a rule such as `padding: var(--hb-space-8) var(--hb-gutter)` at a
 * viewport width without a browser. jsdom does no layout; this is the arithmetic only.
 */
const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8");

const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every `--name: value;` in a sheet, the last declaration winning (media blocks excluded). */
export function declaredTokens(css: string): Map<string, string> {
  const out = new Map<string, string>();
  const bare = strip(css).replace(/@media[^{]*\{[\s\S]*?\}\s*\}/g, "");
  for (const m of bare.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g))
    out.set(m[1] ?? "", (m[2] ?? "").trim());
  return out;
}

const sheets = (): string[] => [read("./theme.css"), read("./tokens.css")];

/** The token table at a viewport width (the gutter widens from 768 up). */
export function tokenTable(width: number): Map<string, string> {
  const table = new Map<string, string>();
  for (const sheet of sheets())
    for (const [k, v] of declaredTokens(sheet)) table.set(k, v);
  const wide =
    /@media \(min-width: 768px\)\s*\{[\s\S]*?--hb-gutter:\s*([^;]+);/.exec(
      strip(read("./tokens.css")),
    );
  if (width >= 768 && wide?.[1]) table.set("--hb-gutter", wide[1].trim());
  return table;
}

/**
 * Replaces var(--x) and var(--x, fallback) with the token's value (an unknown token without a fallback stays as it is) and env(name, fallback)
 * with `safe[name]` px (default 0), repeating until nothing is left to resolve.
 */
export function resolveVars(
  value: string,
  width: number,
  safe: Readonly<Record<string, number>> = {},
): string {
  const table = tokenTable(width);
  let v = value;
  for (let i = 0; i < 12; i++) {
    const next = v
      .replace(
        /env\(\s*(safe-area-inset-[a-z]+)\s*(?:,\s*[^)]*)?\)/g,
        (_m, name: string) => `${safe[name] ?? 0}px`,
      )
      .replace(
        /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g,
        (m: string, name: string, fallback?: string) =>
          table.get(name) ?? fallback ?? m,
      );
    if (next === v) break;
    v = next;
  }
  return v;
}
