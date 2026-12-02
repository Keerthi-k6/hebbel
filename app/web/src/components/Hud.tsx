import { TIERS, type TierId } from "@hebbel/contracts";
import { motion } from "motion/react";
import { bumpProps, useMotionOff } from "./motion-props";
import {
  BATCH_COUNT,
  EMPTY_GLYPH,
  SIGNAL_LOST,
  TIMEOUT_GLYPH,
} from "./share-text";
import { isTierId } from "./tiers";

/** The run maximum: seven Frontier answers (the brief's rule). */
export const RUN_MAX_POINTS = 700;

/** The pixel charge: the run score as a percentage of 700, clamped to 0..100 (D-067b). */
export function chargePercent(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, Math.round((score / RUN_MAX_POINTS) * 100)));
}

export interface HudProps {
  /** The round on screen, 1 to 7. Default: the first round without an answer. */
  round?: number;
  /** The run score, the display-only points total (D-067b). Default: the strip total. */
  score?: number;
  /** One entry per prompt, in order; "timeout" for a round that ran out of time (B-26); null for a prompt not yet answered. */
  strip: readonly (TierId | "timeout" | null)[];
  /** Gone from the status bar since P1-76. The dev lab still passes these; the HUD ignores them. */
  modelB?: number;
  todayB?: number;
  epoch?: number;
  batch?: number;
  loss?: number;
}

const num = (n: number) => (Number.isFinite(n) ? n : 0);

/** The strip total, the same display-only mapping the score box shows (D-067b). */
function stripScore(strip: readonly (TierId | "timeout" | null)[]): number {
  let total = 0;
  for (const t of strip) if (isTierId(t)) total += TIERS[t].points;
  return total;
}

export function Hud({ round, score, strip }: HudProps) {
  const off = useMotionOff();
  const answered = strip.filter((t) => t !== null).length;
  const roundNo = Math.min(
    BATCH_COUNT,
    Math.max(1, Math.round(num(round ?? answered + 1))),
  );
  const run = Math.max(0, Math.round(num(score ?? stripScore(strip))));
  const charge = chargePercent(run);
  return (
    <header className="hb-hud hb-glass">
      <div className="hb-hbox">
        <span className="hb-l hb-caps">Score</span>
        {/* key restarts the bump animation when the value changes; motion props are empty when motion is off. */}
        <motion.span className="hb-v" key={`s${run}`} {...bumpProps(off)}>
          {run}
        </motion.span>
        <span className="hb-s">this run</span>
      </div>
      <div className="hb-prog">
        <ol className="hb-strip" aria-label="This run's answers">
          {Array.from({ length: BATCH_COUNT }, (_, i) => {
            const t = strip[i];
            const tier = isTierId(t) ? TIERS[t] : null;
            const lost = t === "timeout";
            const position = `Round ${i + 1}`;
            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven slots
                key={i}
                className="hb-sq"
                data-filled={tier ? "true" : "false"}
                data-lost={lost ? "true" : undefined}
                aria-current={
                  i === answered && answered < BATCH_COUNT ? "step" : undefined
                }
                aria-label={
                  tier
                    ? `${position}: ${tier.name}`
                    : lost
                      ? `${position}: ${SIGNAL_LOST}`
                      : `${position}: not answered`
                }
                style={tier ? { background: tier.color } : undefined}
              >
                <span aria-hidden="true">
                  {tier ? tier.glyph : lost ? TIMEOUT_GLYPH : EMPTY_GLYPH}
                </span>
              </li>
            );
          })}
        </ol>
        <div className="hb-count hb-caps">
          Round {roundNo} / {BATCH_COUNT}
        </div>
      </div>
      <div className="hb-hbox hb-right">
        <span className="hb-l hb-caps">Pixel charge</span>
        <motion.span className="hb-v" key={`c${charge}`} {...bumpProps(off)}>
          {charge}%
        </motion.span>
        <span className="hb-s">of {RUN_MAX_POINTS}</span>
      </div>
    </header>
  );
}
