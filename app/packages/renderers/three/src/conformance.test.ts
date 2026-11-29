import { runRendererConformance } from "../../conformance/src";
import { fakeSurfaceFactory } from "./fake-surface";
import { ThreeRenderer } from "./renderer";

runRendererConformance(
  "three",
  ({ clock }) =>
    new ThreeRenderer({
      raf: clock.raf,
      caf: clock.caf,
      createSurface: fakeSurfaceFactory().factory,
    }),
);
