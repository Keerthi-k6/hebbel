import type { ReactNode } from "react";
import { ReduceEffectsContext } from "./motion-props";

export interface HebbelRootProps {
  /** One switch for both CSS effects and Motion animation. */
  reduceEffects: boolean;
  children: ReactNode;
}

/** Wrap the whole interface in this. It keeps the CSS and Motion reduce-effects behaviour in step. */
export function HebbelRoot({ reduceEffects, children }: HebbelRootProps) {
  return (
    <div
      className="hb-root"
      data-reduce-effects={reduceEffects ? "true" : "false"}
    >
      <ReduceEffectsContext.Provider value={reduceEffects}>
        {children}
      </ReduceEffectsContext.Provider>
    </div>
  );
}
