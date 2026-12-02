import { TIER_IDS } from "@hebbel/contracts";
import type { MascotStage } from "./Mascot";
import { ResultCard, type ResultCardData } from "./ResultCard";

const EXAMPLES: ResultCardData[] = [
  ...TIER_IDS.map(
    (tier): ResultCardData => ({ kind: "scored", tier, display: "example" }),
  ),
  { kind: "lost" },
];

export function CardGallery({
  mascotStage = 3,
}: {
  mascotStage?: MascotStage;
}) {
  return (
    <ul className="hb-gallery" aria-label="Every result card">
      {EXAMPLES.map((result) => (
        <li key={result.kind === "scored" ? result.tier : "lost"}>
          <ResultCard result={result} mascotStage={mascotStage} inGallery />
        </li>
      ))}
    </ul>
  );
}
