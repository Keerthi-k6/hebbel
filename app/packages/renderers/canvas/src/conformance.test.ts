import { runRendererConformance } from "../../conformance/src";
import { CanvasRenderer } from "./renderer";

runRendererConformance(
  "canvas",
  ({ clock }) => new CanvasRenderer({ raf: clock.raf, caf: clock.caf }),
);
