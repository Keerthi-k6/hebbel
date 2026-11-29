import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = (rel: string) => new URL(`../${rel}`, import.meta.url);
const page = readFileSync(src("pages/dev/lab.astro"), "utf8");

const BAD = /\.tsx\b|import\s*\(/;

/** Returns the body of every plain <script> tag in the page. */
function scripts(source: string): string[] {
  return [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => m[1] ?? "",
  );
}

describe("dev lab page", () => {
  it("renders the lab as a client:only react island with the stub as fallback", () => {
    expect(page).toMatch(/<LabGate\s+client:only="react"/);
    expect(page).toContain("Not available in this build.");
  });

  it("does not import a .tsx module through a plain script", () => {
    for (const body of scripts(page)) expect(body).not.toMatch(BAD);
  });

  it("the script check catches a bad page", () => {
    const bad = `<script>import("../lab/Lab.tsx")</script>`;
    expect(scripts(bad).some((b) => BAD.test(b))).toBe(true);
  });

  it("carries the viewport meta the floating interface needs", () => {
    expect(page).toContain("VIEWPORT_META");
  });
});

describe("old dev pages", () => {
  it("no longer exist as routes", () => {
    expect(existsSync(src("pages/dev/renderers.astro"))).toBe(false);
    expect(existsSync(src("pages/dev/ui.astro"))).toBe(false);
  });

  it("the old components/dev folder is gone", () => {
    expect(existsSync(src("components/dev"))).toBe(false);
  });

  it("the route check can fail: the lab page does exist", () => {
    expect(existsSync(src("pages/dev/lab.astro"))).toBe(true);
  });
});
