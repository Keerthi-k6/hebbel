import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LabGallery } from "./LabGallery";

describe("LabGallery", () => {
  it("shows all seven card types and the share card", () => {
    const h = renderToStaticMarkup(<LabGallery reduceEffects={false} />);
    expect(h.match(/<li/g)?.length).toBeGreaterThanOrEqual(7);
    expect(h).toContain("Share card");
    // The share card renders the brief's block from the lab fixture (P1-79).
    expect(h).toContain("HEBBEL · 285 / 700");
    expect(h).toContain("Pixel charge · 41%");
  });

  it("passes the reduce-effects switch to the root", () => {
    const h = renderToStaticMarkup(<LabGallery reduceEffects />);
    expect(h).toContain('data-reduce-effects="true"');
  });
});
