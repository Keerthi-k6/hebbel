/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The word is built from parts so this file does not trip its own test.
const BANNED = ["cir", "cuit"].join("");

const SRC = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("..", import.meta.url));

describe("deep space only (D-035)", () => {
  it("has no board, chip, pad or trace code in the package source", () => {
    const files = [
      ...readdirSync(SRC)
        .filter((f) => /\.(ts|tsx|json)$/.test(f))
        .map((f) => `${SRC}${f}`),
      `${ROOT}package.json`,
    ];
    expect(files.length).toBeGreaterThan(8);
    const hits = files.filter((f) =>
      readFileSync(f, "utf8").toLowerCase().includes(BANNED),
    );
    expect(hits).toEqual([]);
  });

  it("has no background module for a board any more", () => {
    expect(readdirSync(SRC)).not.toContain("background.ts");
    expect(readdirSync(SRC)).not.toContain("background.test.ts");
  });
});
