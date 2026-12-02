import { TIERS, type TierId } from "@hebbel/contracts";
import { motion } from "motion/react";
import {
  type CSSProperties,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useMotionOff } from "./motion-props";
import { type ResultCardData, rarityLine } from "./ResultCard";
import { SIGNAL_LOST_LINE, safeHttpUrl, TIER_LINES } from "./tiers";
import {
  advanceHint,
  autoAdvances,
  startAdvance,
  VERDICT_ADVANCE_SECONDS,
} from "./verdict-advance";

export interface VerdictProps {
  result: ResultCardData;
  /** The round just answered is the last of the day: no auto-advance, "See result". */
  last?: boolean;
  /** Starts the next round (or, on the last round, the result). Called at most once. */
  onNext: () => void;
}

export const NEXT_LABEL = "Next";
export const SEE_RESULT_LABEL = "See result";

const IN = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.25, ease: "easeOut" },
} as const;

/**
 * The in-scene verdict (docs/ui-spec-v1.md): the tier word large in its colour with its glyph,
 * the player's answer, the points, the rarity line and the dry quip, every line wrapped in
 * full. Nothing here is clipped or ellipsised, and nothing hides behind the button: only the
 * body scrolls, and the Next row sits outside it. It lives in the dock, so the scene (the
 * network and the mascot) keeps the free area above it.
 *
 * Reveal rules are the old card's: the rarity line comes from `rarityLine`, which drops the
 * top answers for a wrong answer (B-03), and the points come from TIERS, never a payload.
 * A tap anywhere on the panel skips the wait; the live announcement stays in
 * ResultAnnouncer, so the countdown text is aria-hidden and never read tick by tick.
 */
export function Verdict({ result, last = false, onNext }: VerdictProps) {
  const off = useMotionOff();
  const auto = autoAdvances({ reduceEffects: off, last });
  const [left, setLeft] = useState<number | null>(
    auto ? VERDICT_ADVANCE_SECONDS : null,
  );
  const advance = useRef<ReturnType<typeof startAdvance> | null>(null);
  const latest = useRef(onNext);
  latest.current = onNext;
  useEffect(() => {
    const a = startAdvance({
      auto,
      onTick: setLeft,
      onAdvance: () => latest.current(),
    });
    advance.current = a;
    return () => {
      a.cancel();
      advance.current = null;
    };
  }, [auto]);
  const panel = useRef<HTMLElement>(null);
  // Any touch or focus outside the panel (Menu, Controls, the scene) or leaving the tab holds
  // the countdown: the next round's clock must not start under an open dialog or drawer.
  useEffect(() => {
    if (!auto) return;
    const hold = () => advance.current?.hold();
    const outside = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) hold();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") hold();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [auto]);
  const skip = () => advance.current?.skip();
  const onPanelClick = (e: MouseEvent<HTMLElement>) => {
    // The source link and the button have their own jobs.
    const target = e.target as Element;
    if (target.closest("a")) {
      advance.current?.hold();
      return;
    }
    if (target.closest("button")) return;
    skip();
  };

  const lost = result.kind === "lost";
  const tierId: TierId = result.kind === "scored" ? result.tier : "hall";
  const tier = TIERS[tierId];
  const answer =
    result.kind === "scored" ? (result.display ?? result.answer ?? "") : "";
  const link =
    result.kind === "scored" && result.source
      ? safeHttpUrl(result.source.url)
      : null;
  const sourceTitle =
    result.kind === "scored" ? result.source?.title : undefined;
  // A wrong answer never names the accepted answers, even if a reply carried them (B-03).
  const rare = rarityLine(
    result.rarity,
    result.kind === "scored" && result.tier === "hall",
  );
  const title = lost ? "Signal lost" : tier.name;
  const glyph = lost ? "◌" : tier.glyph;
  const points = lost ? 0 : tier.points;
  const quip = lost ? SIGNAL_LOST_LINE : TIER_LINES[tierId];
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: the tap-anywhere skip is a convenience; the Next button is the keyboard and screen reader path.
    <motion.article
      ref={panel}
      className="hb-verdict"
      data-tier={lost ? "lost" : tierId}
      style={lost ? undefined : ({ "--rc": tier.color } as CSSProperties)}
      aria-label={`${title} verdict`}
      onClick={onPanelClick}
      {...(off ? { initial: false as const } : IN)}
    >
      <div className="hb-vbody">
        <h3 className="hb-vtier">
          <span className="hb-vglyph" aria-hidden="true">
            {glyph}
          </span>
          <span>{title}</span>
        </h3>
        {answer ? <p className="hb-vans">“{answer}”</p> : null}
        <p className="hb-vpts">+{points} pts</p>
        {rare ? <p className="hb-vrare">{rare}</p> : null}
        <p className="hb-vquip">{quip}</p>
        {result.explanation ? (
          <p className="hb-vexp">{result.explanation}</p>
        ) : null}
        {link ? (
          <p className="hb-vsrc">
            <a href={link} target="_blank" rel="noopener noreferrer">
              {sourceTitle || "Source"}
            </a>
          </p>
        ) : null}
      </div>
      <div className="hb-vfoot">
        {left !== null ? (
          <span className="hb-vhint" aria-hidden="true">
            {advanceHint(left)}
          </span>
        ) : null}
        <button
          type="button"
          className={`hb-btn ${last ? "hb-k-primary" : "hb-k-secondary"} hb-vnext`}
          onClick={skip}
        >
          {last ? SEE_RESULT_LABEL : NEXT_LABEL}
        </button>
      </div>
    </motion.article>
  );
}
