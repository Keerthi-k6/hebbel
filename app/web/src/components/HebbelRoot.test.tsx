import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerTag } from "./AnswerTag";
import { HebbelRoot } from "./HebbelRoot";

describe("HebbelRoot", () => {
  it("sets the class and the reduce-effects attribute", () => {
    const on = render(<HebbelRoot reduceEffects>x</HebbelRoot>);
    expect(on).toContain('class="hb-root"');
    expect(on).toContain('data-reduce-effects="true"');
    expect(render(<HebbelRoot reduceEffects={false}>x</HebbelRoot>)).toContain(
      'data-reduce-effects="false"',
    );
  });
  it("turns Motion off for children when reduceEffects is set", () => {
    const html = (r: boolean) =>
      render(
        <HebbelRoot reduceEffects={r}>
          <AnswerTag answer="zed" />
        </HebbelRoot>,
      );
    // Motion renders the initial state inline; with motion off the tag is already at its final state.
    expect(html(true)).not.toContain("opacity:0");
    expect(html(false)).toContain("opacity:0");
  });
});
