/**
 * Reads the static assets directory of the production environment out of
 * app/api/wrangler.toml (added by P1-113), so the web-side build test can prove
 * that the runbook's build output (step 8) lands in the directory the Worker
 * serves (step 9). Read only: this module never edits the Worker config.
 *
 * A small line-based reader is enough: wrangler.toml is flat, machine-written
 * and validated by the api-side config test. It handles the two TOML shapes a
 * static assets config can take:
 *
 *   [env.production.assets]
 *   directory = "../web/dist"
 *
 *   [env.production]
 *   assets = { directory = "../web/dist" }
 */

/** True when the current TOML table is the production environment or a child of it. */
function isProductionSection(section: string): boolean {
  return section === "env.production" || section.startsWith("env.production.");
}

/**
 * The assets directory of the production environment, or undefined when the
 * production block (or its assets config) is not there yet.
 */
export function productionAssetsDirectory(toml: string): string | undefined {
  let section = "";
  for (const rawLine of toml.split("\n")) {
    const line = rawLine.trim();
    const header = /^\[([^[\]]+)\]$/.exec(line);
    if (header?.[1] !== undefined) {
      section = header[1].trim();
      continue;
    }
    if (!isProductionSection(section) || line.startsWith("#")) continue;
    const ownLine = /^directory\s*=\s*"([^"]+)"/.exec(line);
    if (ownLine?.[1] !== undefined) return ownLine[1];
    const inline = /assets\s*=\s*\{[^}]*directory\s*=\s*"([^"]+)"/.exec(line);
    if (inline?.[1] !== undefined) return inline[1];
  }
  return undefined;
}
