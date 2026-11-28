import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "astro";
import { afterAll, describe, expect, it } from "vitest";

const webRoot = resolve(
  fileURLToPath(new URL(".", import.meta.url)),
  "../../..",
);
const cacheDir = resolve(webRoot, "../.cache");
mkdirSync(cacheDir, { recursive: true });
const out = mkdtempSync(join(cacheDir, "gallery-build-"));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("production build", () => {
  it("ships no gallery or renderer code", async () => {
    // Vitest sets NODE_ENV=test, which would make import.meta.env.DEV true.
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await build({
        root: webRoot,
        outDir: out,
        logLevel: "silent",
        mode: "production",
      });
    } finally {
      process.env.NODE_ENV = before;
    }
    const markers = [
      "RendererGallery",
      "renderer-canvas",
      "CanvasRenderer",
      "onRouteLaid",
      "Hook calls",
      "mountGallery",
    ];
    for (const file of files(out)) {
      const text = readFileSync(file, "utf8");
      for (const m of markers) {
        expect(text.includes(m), `${m} found in ${file}`).toBe(false);
      }
    }
    const page = files(out).find((f) => f.endsWith("dev/renderers/index.html"));
    if (page) expect(readFileSync(page, "utf8")).toContain("Not available");
  }, 60_000);
});
