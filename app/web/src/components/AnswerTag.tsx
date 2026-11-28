import { motion } from "motion/react";
import { enterProps, useMotionOff } from "./motion-props";

export interface AnswerTagProps {
  /** Plain text. Rendered as text only, never HTML. */
  answer: string;
}

export function AnswerTag({ answer }: AnswerTagProps) {
  const off = useMotionOff();
  return (
    <motion.span className="hb-tag" title={answer} {...enterProps(off)}>
      {answer}
    </motion.span>
  );
}
