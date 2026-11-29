export type HookName = "onRouteLaid" | "onSignalArrived" | "onBackwardDone";
export const HOOK_ORDER: readonly HookName[] = [
  "onRouteLaid",
  "onSignalArrived",
  "onBackwardDone",
];

/** Returns the first hook call that breaks the route, signal, backward order, or null. */
export function orderProblem(calls: readonly HookName[]): string | null {
  for (let i = 0; i < calls.length; i++) {
    if (calls[i] !== HOOK_ORDER[i]) {
      return `call ${i + 1} was ${calls[i]}, expected ${HOOK_ORDER[i] ?? "nothing"}`;
    }
  }
  return null;
}
