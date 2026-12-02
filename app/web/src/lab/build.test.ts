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

const webRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "../..");
// Inside web/ so the prerender entry resolves web/node_modules (Astro 7 needs devalue there).
// The folder is gitignored and removed after the run.
const cacheDir = resolve(webRoot, ".cache");
mkdirSync(cacheDir, { recursive: true });
const out = mkdtempSync(join(cacheDir, "lab-build-"));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

afterAll(() => rmSync(out, { recursive: true, force: true }));

/**
 * Strings that only the dev lab (and the deleted gallery and preview) carried. If one shows up
 * in dist/, dev code reached the production build (D-017). The renderer ships with the game, so
 * its own names are not listed here.
 */
export const LAB_MARKERS = [
  "__hebbelLab",
  "__hebbelPlay",
  "Lab controls",
  "Hooks, in the order they fire",
  "Dead end (plays as a hallucination)",
  "Fixture text, not a real explanation.",
  "Name a tool people use to track bugs in code.",
  "Show every expression on one sheet",
  "Still learning.",
  // The old dev pages, which must stay gone:
  "RendererGallery",
  "Hook calls",
  "UiPreview",
  "Fake explanation for the preview",
];

describe("production build", () => {
  it("production build ships no dev lab code", async () => {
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
      if (before === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = before;
      if (telemetryBefore === undefined)
        delete process.env.ASTRO_TELEMETRY_DISABLED;
      else process.env.ASTRO_TELEMETRY_DISABLED = telemetryBefore;
    }
    const all = files(out);
    for (const file of all) {
      const text = readFileSync(file, "utf8");
      for (const m of LAB_MARKERS) {
        expect(text.includes(m), `${m} found in ${file}`).toBe(false);
      }
    }
    // The old routes are gone. The lab route is only a stub, if it is built at all.
    expect(all.some((f) => f.endsWith("dev/renderers/index.html"))).toBe(false);
    expect(all.some((f) => f.endsWith("dev/ui/index.html"))).toBe(false);
    const page = all.find((f) => f.endsWith("dev/lab/index.html"));
    if (page) {
      const html = readFileSync(page, "utf8");
      expect(html).toContain("Not available in this build.");
      expect(html).not.toContain("Play batch");
    }
  }, 60_000);

  it("the marker check catches lab code", () => {
    const leaked = "<script>window.__hebbelLab = {}</script>";
    expect(LAB_MARKERS.some((m) => leaked.includes(m))).toBe(true);
  });
});
