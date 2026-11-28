import { runRendererConformance } from "../../conformance/src";
import { fakeGfxFactory } from "./fake-gfx";
import { PixiRenderer } from "./renderer";

runRendererConformance(
  "pixi",
  ({ clock }) =>
    new PixiRenderer({
      raf: clock.raf,
      caf: clock.caf,
      createGfx: fakeGfxFactory().factory,
    }),
);
