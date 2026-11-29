import { TIERS, type TierId } from "@hebbel/contracts";
import { motion } from "motion/react";
import { bumpProps, useMotionOff } from "./motion-props";
import { BATCH_COUNT, EMPTY_GLYPH } from "./share-text";
import { isTierId } from "./tiers";

export interface HudProps {
  /** Total model size in billions of parameters. */
  modelB: number;
  /** Billions gained today. */
  todayB: number;
  /** One entry per prompt, in order; null for a prompt not yet answered. */
  strip: readonly (TierId | null)[];
  epoch: number;
  /** Number of answered batches, 0 to 7. */
  batch: number;
  loss: number;
}

const num = (n: number) => (Number.isFinite(n) ? n : 0);

export function Hud({ modelB, todayB, strip, epoch, batch, loss }: HudProps) {
  const off = useMotionOff();
  const size = Math.max(0, Math.round(num(modelB)));
  const today = Math.max(0, Math.round(num(todayB)));
  const done = Math.min(BATCH_COUNT, Math.max(0, Math.round(num(batch))));
  const lossText = Number.isFinite(loss) ? loss.toFixed(2) : "–";
  return (
    <header className="hb-hud hb-glass">
      <div className="hb-hbox">
        <span className="hb-l hb-caps">Model</span>
        {/* key restarts the bump animation when the value changes; motion props are empty when motion is off. */}
        <motion.span className="hb-v" key={`m${size}`} {...bumpProps(off)}>
          {size}B
        </motion.span>
        <span className="hb-s">+{today}B today</span>
      </div>
      <div className="hb-prog">
        <ol className="hb-strip" aria-label="Today's answers">
          {Array.from({ length: BATCH_COUNT }, (_, i) => {
            const t = strip[i];
            const tier = isTierId(t) ? TIERS[t] : null;
            const position = `Batch ${i + 1}`;
            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven slots
                key={i}
                className="hb-sq"
                data-filled={tier ? "true" : "false"}
                aria-current={
                  i === done && done < BATCH_COUNT ? "step" : undefined
                }
                aria-label={
                  tier
                    ? `${position}: ${tier.name}`
                    : `${position}: not answered`
                }
                style={tier ? { background: tier.color } : undefined}
              >
                <span aria-hidden="true">
                  {tier ? tier.glyph : EMPTY_GLYPH}
                </span>
              </li>
            );
          })}
        </ol>
        <div className="hb-count hb-caps">
          Epoch {Math.max(1, Math.round(num(epoch)))} · batch {done} of{" "}
          {BATCH_COUNT}
        </div>
      </div>
      <div className="hb-hbox hb-right">
        <span className="hb-l hb-caps">Loss</span>
        <motion.span className="hb-v" key={`l${lossText}`} {...bumpProps(off)}>
          {lossText}
        </motion.span>
        <span className="hb-s">
          epoch {Math.max(1, Math.round(num(epoch)))}
        </span>
      </div>
    </header>
  );
}
