import { beforeAll, describe, expect, it } from "vitest";

const REQUIRED = [
  "**/.dev.vars",
  "**/.dev.vars.*",
  "**/.env",
  "**/.env.*",
  "**/*.pem",
  "**/*.key",
];
const VITE_DEFAULTS = [".env", ".env.*", "*.{crt,pem}", "**/.git/**"];

// Variable path keeps tsc from asking for types for the .mjs file.
const configPath = "../astro.config.mjs";

// Loading the Astro config pulls in Astro and Tailwind, which is slow under load.
const LOAD_TIMEOUT_MS = 30000;

async function loadDeny(): Promise<string[]> {
  const mod: unknown = await import(/* @vite-ignore */ configPath);
  const config = (
    mod as { default: { vite?: { server?: { fs?: { deny?: string[] } } } } }
  ).default;
  return config.vite?.server?.fs?.deny ?? [];
}

function missing(deny: string[]): string[] {
  return REQUIRED.filter((p) => !deny.includes(p));
}

describe("dev server fs.deny", () => {
  let deny: string[] = [];

  beforeAll(async () => {
    deny = await loadDeny();
  }, LOAD_TIMEOUT_MS);

  it("lists every secret pattern", async () => {
    expect(missing(deny)).toEqual([]);
  });

  it("keeps Vite's own defaults", async () => {
    for (const p of VITE_DEFAULTS) expect(deny).toContain(p);
  });

  it("fails when a pattern is removed", async () => {
    for (const p of REQUIRED) {
      expect(missing(deny.filter((d) => d !== p))).toEqual([p]);
    }
  });
});
