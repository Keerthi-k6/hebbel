// Resolve hook: lets Node load the workspace TypeScript packages, which use extensionless imports.
import { existsSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const NODE_MODULES = fileURLToPath(
  new URL("../../../node_modules/", import.meta.url),
);
const HAS_EXT = /\.[cm]?[jt]s$|\.json$/;

/** @param {string} path @returns {string | null} */
function withTs(path) {
  if (existsSync(`${path}.ts`)) return `${path}.ts`;
  if (
    existsSync(path) &&
    statSync(path).isDirectory() &&
    existsSync(`${path}/index.ts`)
  ) {
    return `${path}/index.ts`;
  }
  return null;
}

/**
 * @param {string} specifier
 * @param {{ parentURL?: string }} context
 * @param {(s: string, c: unknown) => Promise<unknown>} next
 */
export async function resolve(specifier, context, next) {
  if (!HAS_EXT.test(specifier)) {
    let base = null;
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:")
    ) {
      base = fileURLToPath(new URL(specifier, context.parentURL));
    } else if (/^@hebbel\/[^/]+\/src\//.test(specifier)) {
      // Deep import into a workspace package, for example the provider adapters.
      base = `${NODE_MODULES}${specifier}`;
    }
    const file = base ? withTs(base) : null;
    if (file) return next(pathToFileURL(file).href, context);
  }
  return next(specifier, context);
}
