import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FloatingLayout } from "./FloatingLayout";

describe("FloatingLayout", () => {
  it("renders top, centre and dock in order, with the centre between them", () => {
    const html = render(
      <FloatingLayout
        top={<i>TOP</i>}
        center={<i>MID</i>}
        bottom={<i>LOW</i>}
      />,
    );
    const at = ["TOP", "MID", "LOW"].map((t) => html.indexOf(t));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(html).toContain('class="hb-hero"');
    expect(html).toContain('data-compact="false"');
  });
  it("renders an empty middle when there is no result card", () => {
    const html = render(<FloatingLayout top="a" bottom="b" />);
    expect(html).toContain('<div class="hb-center"></div>');
  });
});
