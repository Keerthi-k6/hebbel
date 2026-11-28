import type { MascotVisual } from "@hebbel/contracts";
import { STAGE_AT } from "./rules";

/** Mascot stage from total model size in B: init, tiny, small, large, frontier. */
export function stageFor(totalPoints: number): MascotVisual["stage"] {
  if (!Number.isFinite(totalPoints)) {
    throw new RangeError("totalPoints must be a finite number");
  }
  let stage: MascotVisual["stage"] = 0;
  STAGE_AT.forEach((at, i) => {
    if (totalPoints >= at) stage = i as MascotVisual["stage"];
  });
  return stage;
}
