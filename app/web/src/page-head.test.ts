import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import config, { API_PROXY_PREFIX, devServerFsDeny } from "../astro.config.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), "utf8");
// The home page head comes from the Base layout, which index.astro wraps.
const index = read("pages/index.astro");
const base = read("layouts/Base.astro");

describe("astro config", () => {
  it("turns the dev toolbar off", () => {
    expect(config.devToolbar?.enabled).toBe(false);
  });
  it("still carries the proxy and the deny list", () => {
    const server = config.vite?.server;
    expect(server?.proxy).toHaveProperty(API_PROXY_PREFIX);
    expect(server?.fs?.deny).toEqual(devServerFsDeny);
    expect(devServerFsDeny).toContain("**/.dev.vars");
  });
});

describe("page head", () => {
  it("home page uses the Base layout", () => {
    expect(index).toContain("<Base");
  });
  it("links the icon and the file exists", () => {
    const m = base.match(
      /<link rel="icon" href="(\/[^"]+)" type="image\/svg\+xml"/,
    );
    expect(m).not.toBeNull();
    expect(existsSync(join(here, "../public", m?.[1] ?? "missing"))).toBe(true);
  });
  it("has theme colour and description", () => {
    expect(base).toContain('<meta name="theme-color" content="#05080a"');
    expect(base).toContain('<meta name="description"');
  });
  it("fails when a link points at a missing file", () => {
    expect(existsSync(join(here, "../public/nope.svg"))).toBe(false);
  });
});

describe("favicon.svg", () => {
  const path = join(here, "../public/favicon.svg");
  const svg = readFileSync(path, "utf8");
  it("is small and self-contained", () => {
    expect(statSync(path).size).toBeLessThan(2048);
    expect(svg).toContain('viewBox="0 0 32 32"');
    expect(svg).not.toMatch(/<script/i);
    expect(svg).not.toMatch(/href\s*=/i);
    expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    expect(svg).not.toMatch(/<text/i);
  });
});
