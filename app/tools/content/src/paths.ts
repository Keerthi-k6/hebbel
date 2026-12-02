import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** app/tools/content/src -> repository root. */
export const defaultRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

export class ContentError extends Error {}

export function dirs(root: string) {
  const content = resolve(root, "content");
  return {
    days: resolve(content, "days"),
    bank: resolve(content, "bank"),
    staging: resolve(content, "staging"),
    stagingDays: resolve(content, "staging", "days"),
    stagingExtracts: resolve(content, "staging", "extracts"),
    stagingReports: resolve(content, "staging", "reports"),
  };
}

/** Resolves `target` and refuses anything that is not inside `base`. */
export function insideOrThrow(base: string, target: string): string {
  const full = resolve(target);
  const rel = relative(resolve(base), full);
  if (rel === "" || rel.startsWith("..") || rel.split(sep).includes("..")) {
    throw new ContentError(`refusing to write outside ${base}: ${target}`);
  }
  return full;
}

/** Guarded JSON write: the file must sit inside `base`. */
export function writeJsonInside(
  base: string,
  target: string,
  data: unknown,
): string {
  const full = insideOrThrow(base, target);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(data, null, 2)}\n`);
  return full;
}

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}
