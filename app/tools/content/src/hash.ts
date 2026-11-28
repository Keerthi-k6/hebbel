import { createHash } from "node:crypto";
import type { Day } from "@hebbel/contracts";

/** Hash of what players and scoring depend on (prompts only), so edits are detectable. */
export function contentHash(prompts: Day["prompts"]): string {
  return createHash("sha256")
    .update(JSON.stringify(prompts))
    .digest("hex")
    .slice(0, 12);
}
