import type { RarityReveal, TierId } from "@hebbel/contracts";
import { TIERS } from "@hebbel/contracts";
import { motion } from "motion/react";
import type { CSSProperties } from "react";
import { Mascot, type MascotMood, type MascotStage } from "./Mascot";
import { useMotionOff } from "./motion-props";
import { SIGNAL_LOST_LINE, safeHttpUrl, TIER_LINES } from "./tiers";

export type ResultCardData =
  | {
      kind: "scored";
      tier: TierId;
      /** Matched display form, or null. Plain text. Shown struck through for a hallucination. */
      display: string | null;
      /** The player's own text, used when display is null. Plain text. */
      answer?: string;
      explanation?: string;
      source?: { url: string; title?: string };
      rarity?: RarityReveal;
    }
  | { kind: "lost"; explanation?: string; rarity?: RarityReveal };

export interface ResultCardProps {
  result: ResultCardData;
  mascotStage: MascotStage;
  /** Hides the Continue button (gallery use) when omitted. */
  onContinue?: () => void;
  /** Gallery cards sit in a grid and do not animate in. */
  inGallery?: boolean;
  /**
   * Bottom-sheet form (P1-56): mascot at the left of the tier and answer, a points row, and a
   * clamped explanation. The game dock uses this; the gallery does not.
   */
  sheet?: boolean;
  /**
   * Label for the continue button (P1-78): "Next round" by default, "See recap" on the seventh
   * result (the brief's solo-run table).
   */
  continueLabel?: string;
}

/** Card mood per tier (D-038, D-089 item 5). Signal lost uses "dim", as the reference page's
 * lost card does and the scene's timeout mood already does. */
export const MOODS: Record<TierId, MascotMood> = {
  hall: "dizzy",
  slop: "meh",
  baseline: "meh",
  fine: "happy",
  emergent: "happy",
  frontier: "smug",
};

function pctText(p: number): string {
  if (!Number.isFinite(p)) return "?";
  return p < 1 ? p.toFixed(1) : String(Math.round(p));
}

/** Plain-text rarity line. Everything here is rendered as text by React. When `hideTop`
 * is set the top list is left out: a wrong answer never names the accepted answers
 * (B-03) — the card shows the tier and the player's own share line only. */
export function rarityLine(
  rarity: RarityReveal | undefined,
  hideTop = false,
): string {
  if (!rarity) return "";
  const parts: string[] = [];
  if (rarity.sharePct === null) parts.push("no match");
  else
    parts.push(
      `${rarity.estimated ? "about " : ""}${pctText(rarity.sharePct)}% gave this answer`,
    );
  if (rarity.estimated) parts.push("estimate");
  if (!hideTop) {
    const top = rarity.top
      .slice(0, 3)
      .map((t) => `${t.display} ${pctText(t.pct)}%`);
    if (top.length > 0) parts.push(`top: ${top.join(", ")}`);
  }
  return parts.join(" · ");
}

/** One short slide-up for the sheet (P1-56). Motion is skipped when motion is off. */
const SHEET_IN = {
  initial: { opacity: 0, y: 28 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.25, ease: "easeOut" },
} as const;

export function ResultCard({
  result,
  mascotStage,
  onContinue,
  inGallery = false,
  sheet = false,
  continueLabel = "Next round",
}: ResultCardProps) {
  const off = useMotionOff();
  const lost = result.kind === "lost";
  const tierId: TierId = result.kind === "scored" ? result.tier : "hall";
  const tier = TIERS[tierId];
  const color = lost ? undefined : tier.color;
  const answer =
    result.kind === "scored" ? (result.display ?? result.answer ?? "") : "";
  const link =
    result.kind === "scored" && result.source
      ? safeHttpUrl(result.source.url)
      : null;
  const sourceTitle =
    result.kind === "scored" ? result.source?.title : undefined;
  // A wrong answer (hall) never names the accepted answers, even if a reply carried
  // them (B-03): the card drops the top list and keeps the player's own share line.
  const rare = rarityLine(
    result.rarity,
    result.kind === "scored" && result.tier === "hall",
  );
  const title = lost ? "Signal lost" : tier.name;
  const glyph = lost ? "◌" : tier.glyph;
  // Points always come from TIERS, never from a payload (D-067b: display only).
  const points = lost ? 0 : tier.points;
  const classes = `hb-reveal${sheet ? " hb-sheet" : ""}${inGallery ? " hb-static" : ""}`;
  return (
    <motion.article
      className={classes}
      data-tier={lost ? "lost" : tierId}
      style={color ? ({ "--rc": color } as CSSProperties) : undefined}
      aria-label={`${title} result`}
      {...(inGallery || !sheet
        ? {}
        : off
          ? { initial: false as const }
          : SHEET_IN)}
    >
      <div className="hb-rbody">
        <div className="hb-rhead">
          {/* Emergent shows the excited face (D-061): the strong happy, as the renderer draws it. */}
          <Mascot
            stage={mascotStage}
            mood={lost ? "dim" : MOODS[tierId]}
            strong={!lost && tierId === "emergent"}
          />
          <div className="hb-rheadtext">
            <h3 className="hb-rtier">
              <span className="hb-rg" aria-hidden="true">
                {glyph}
              </span>
              <span>{title}</span>
            </h3>
            {answer ? <p className="hb-rans">“{answer}”</p> : null}
          </div>
        </div>
        <div className="hb-rmeta">
          <p className="hb-rpts">+{points} pts</p>
        </div>
        <p className="hb-rline">
          {lost ? SIGNAL_LOST_LINE : TIER_LINES[tierId]}
        </p>
        {result.explanation ? (
          <p className="hb-rexp">{result.explanation}</p>
        ) : null}
        {rare ? <p className="hb-rrare">{rare}</p> : null}
        {link ? (
          <p className="hb-rsrc">
            <a href={link} target="_blank" rel="noopener noreferrer">
              {sourceTitle || "Source"}
            </a>
          </p>
        ) : null}
      </div>
      {onContinue ? (
        <button
          type="button"
          className="hb-cta hb-k-primary"
          onClick={onContinue}
        >
          {continueLabel}
        </button>
      ) : null}
    </motion.article>
  );
}

/** The spoken text for a result: the tier name and the display points (D-067b). */
export function resultAnnouncement(result: ResultCardData): string {
  if (result.kind === "lost") return "Signal lost. The timer ran out.";
  const t = TIERS[result.tier];
  return `${t.name}. Plus ${t.points} points.`;
}

/**
 * A polite live region that announces the result. Mount it once, outside the animated card,
 * and change `result`; screen readers read the new text.
 */
export function ResultAnnouncer({ result }: { result: ResultCardData | null }) {
  return (
    <div className="hb-visually-hidden" role="status" aria-live="polite">
      {result ? resultAnnouncement(result) : ""}
    </div>
  );
}
