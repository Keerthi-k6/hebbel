import { TIER_IDS, TIERS } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { isTierId, SIGNAL_LOST_LINE, safeHttpUrl, TIER_LINES } from "./tiers";

describe("tiers helpers", () => {
  it("pins the brief's mascot line for every tier (P1-78)", () => {
    const lines: Record<string, string> = {
      ...TIER_LINES,
      lost: SIGNAL_LOST_LINE,
    };
    // Every tier (and signal lost) has a line. The baseline line may say "weight": it is the
    // brief's verbatim copy; the weight/loss ban is on the card's points row, not this line.
    for (const id of [...TIER_IDS, "lost" as const]) {
      expect(lines[id], id).toBeTruthy();
    }
    expect(TIER_LINES.slop).toBe("Valid. A very short meeting was held.");
    expect(TIER_LINES.baseline).toBe(
      "Solid. A modest weight, a steady signal.",
    );
    expect(TIER_LINES.fine).toBe("Nice pick. The network takes notice.");
    expect(TIER_LINES.emergent).toBe(
      "Several neurons have requested a follow-up.",
    );
    expect(TIER_LINES.frontier).toBe("The entire network is making a fuss.");
    expect(TIER_LINES.hall).toBe(
      "An impressive amount of confidence. A dead end.",
    );
    expect(SIGNAL_LOST_LINE).toBe("Time’s up. Nothing reached the pixel.");
  });
  it("the line table catches the old copy (failure path)", () => {
    // The pre-P1-78 lines name the weight and the model size; the brief's lines do not.
    expect(TIER_LINES.slop).not.toBe("Pure slop. The weight barely moved.");
    expect(TIER_LINES.emergent).not.toBe("Emergent ability unlocked.");
    expect(TIER_LINES.frontier).not.toBe(
      "Frontier. The whole network lights up.",
    );
    expect(TIER_LINES.hall).not.toBe("The model made that one up.");
    expect(SIGNAL_LOST_LINE).not.toBe(
      "The timer ran out before any signal arrived.",
    );
  });
  it("accepts only real tier ids", () => {
    expect(isTierId("slop")).toBe(true);
    expect(isTierId("toString")).toBe(false);
    expect(isTierId(3)).toBe(false);
  });
  it("allows only http and https links", () => {
    expect(safeHttpUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,x")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });
});
