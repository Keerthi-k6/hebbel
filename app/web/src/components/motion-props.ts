import { useReducedMotion as useSystemReducedMotion } from "motion/react";
import { createContext, useContext } from "react";

/** Set true by the page when the player switches on "Reduce effects". */
export const ReduceEffectsContext = createContext(false);

/** True when animation must be off: the system setting or the reduce-effects switch. */
export function motionOff(
  system: boolean | null,
  reduceEffects: boolean,
): boolean {
  return system === true || reduceEffects;
}

export function useMotionOff(): boolean {
  const system = useSystemReducedMotion();
  return motionOff(system, useContext(ReduceEffectsContext));
}

export const CARD_IN = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.35, ease: "easeOut" },
} as const;

export const BUMP = {
  animate: { scale: [1, 1.12, 1] },
  transition: { duration: 0.45, ease: "easeOut" },
} as const;

/** Motion props for an entrance. With motion off, the element renders in its final state. */
export function enterProps(off: boolean) {
  return off ? { initial: false as const } : CARD_IN;
}

/** Motion props for a counter bump. Pair with a key that changes with the value. */
export function bumpProps(off: boolean) {
  return off ? {} : BUMP;
}
