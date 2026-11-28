import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  new URL("../../pages/dev/ui.astro", import.meta.url),
  "utf8",
);

const BAD = /\.tsx\b|import\s*\(/;

function scripts(source: string): string[] {
  return [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => m[1] ?? "",
  );
}

describe("interface preview page", () => {
  it("does not import a .tsx module through a plain script", () => {
    for (const body of scripts(page)) expect(body).not.toMatch(BAD);
  });

  it("renders the preview as a client:only react island", () => {
    expect(page).toMatch(/<DevUi\s+client:only="react"/);
  });

  it("the script check catches a bad page", () => {
    const bad = `<script>import("../x/UiPreview.tsx")</script>`;
    expect(scripts(bad).some((b) => BAD.test(b))).toBe(true);
  });
});
