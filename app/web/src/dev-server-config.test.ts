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

describe("dev server proxy", () => {
  type Proxy = Record<string, { target?: string; changeOrigin?: boolean }>;
  let proxy: Proxy = {};
  let cors: unknown;

  beforeAll(async () => {
    const mod: unknown = await import(/* @vite-ignore */ configPath);
    const config = (
      mod as {
        default: { vite?: { server?: { proxy?: Proxy; cors?: unknown } } };
      }
    ).default;
    proxy = config.vite?.server?.proxy ?? {};
    cors = config.vite?.server?.cors;
  }, LOAD_TIMEOUT_MS);

  it("proxies only /api/v1, to the local API", () => {
    expect(Object.keys(proxy)).toEqual(["/api/v1"]);
    expect(proxy["/api/v1"]?.target).toBe("http://127.0.0.1:8787");
  });

  it("does not proxy any other path", () => {
    const prefixes = Object.keys(proxy);
    for (const path of [
      "/",
      "/api",
      "/api/v2/day/today",
      "/day/today",
      "/@fs/etc",
    ]) {
      expect(prefixes.some((p) => path.startsWith(p))).toBe(false);
    }
    expect(prefixes.some((p) => "/api/v1/day/today".startsWith(p))).toBe(true);
  });

  it("adds no CORS setting", () => {
    expect(cors).toBeUndefined();
  });
});
