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
// Inside web/ so the prerender entry resolves web/node_modules (Astro 7 needs devalue there).
const cacheDir = resolve(webRoot, ".cache");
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
    // Astro telemetry writes an id to ~/.config/astro and posts to Astro's host.
    // Turn it off: nothing may touch files or hosts outside the repo (ADR-001, ADR-015).
    const before = process.env.NODE_ENV;
    const telemetryBefore = process.env.ASTRO_TELEMETRY_DISABLED;
    process.env.NODE_ENV = "production";
    process.env.ASTRO_TELEMETRY_DISABLED = "1";
    try {
      await build({
        root: webRoot,
        outDir: out,
        logLevel: "silent",
        mode: "production",
      });
    } finally {
      process.env.NODE_ENV = before;
      if (telemetryBefore === undefined)
        delete process.env.ASTRO_TELEMETRY_DISABLED;
      else process.env.ASTRO_TELEMETRY_DISABLED = telemetryBefore;
    }
    const markers = [
      "RendererGallery",
      "renderer-canvas",
      "CanvasRenderer",
      "onRouteLaid",
      "Hook calls",
      "UiPreview",
      "Fake explanation for the preview",
      "Still learning.",
    ];
    for (const file of files(out)) {
      const text = readFileSync(file, "utf8");
      for (const m of markers) {
        expect(text.includes(m), `${m} found in ${file}`).toBe(false);
      }
    }
    const page = files(out).find((f) => f.endsWith("dev/renderers/index.html"));
    if (page) expect(readFileSync(page, "utf8")).toContain("Not available");
    const uiPage = files(out).find((f) => f.endsWith("dev/ui/index.html"));
    if (uiPage) expect(readFileSync(uiPage, "utf8")).toContain("Not available");
  }, 60_000);
});
