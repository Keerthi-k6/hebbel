import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PageBar from "./PageBar";

describe("the reading pages' top bar (UI v2 stage 5)", () => {
  const html = renderToStaticMarkup(<PageBar />);

  it("has the Hebbel mark as the home link, then Menu on the right, in one bar", () => {
    expect(html).toContain('class="hb-sitebar hb-pagebar"');
    expect(html).toContain(
      '<a class="hb-brand" href="/" aria-label="Hebbel home">',
    );
    expect(html.indexOf("hb-brand")).toBeLessThan(html.indexOf("hb-menukey"));
    expect(html).toContain(">Menu</button>");
  });

  it("the menu lists the site, with Home first and no run controls", () => {
    for (const label of [
      "Home",
      "How to play",
      "Hall of Fame",
      "Archive",
      "About",
      "Privacy",
    ]) {
      expect(html, label).toContain(label);
    }
    expect(html).not.toContain("Resume");
    expect(html).not.toContain("Settings");
    expect(html).not.toContain("Back to title");
    expect(html.indexOf(">Home<")).toBeLessThan(html.indexOf("How to play"));
  });

  it("shows no sound button before the device has a saved state (failure path)", () => {
    expect(html).not.toContain("hb-soundbtn");
  });
});
