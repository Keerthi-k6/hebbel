import { motion } from "motion/react";
import { enterProps, useMotionOff } from "./motion-props";
import { BATCH_COUNT } from "./share-text";

export interface PromptCardProps {
  /** 1 to 7. */
  position: number;
  text: string;
}

export function PromptCard({ position, text }: PromptCardProps) {
  const off = useMotionOff();
  return (
    <motion.section
      className="hb-prompt hb-glass"
      aria-labelledby="hb-prompt-text"
      key={position}
      {...enterProps(off)}
    >
      <div className="hb-kicker">
        Batch {position} of {BATCH_COUNT}
      </div>
      <h2 className="hb-pq" id="hb-prompt-text">
        {text}
      </h2>
      <p className="hb-hint">▼ rarer answers teach the network more ▼</p>
    </motion.section>
  );
}
