export interface AnswerTagProps {
  /** Plain text. Rendered as text only, never HTML. */
  answer: string;
}

export function AnswerTag({ answer }: AnswerTagProps) {
  return (
    <span className="hb-tag hb-enter" title={answer}>
      {answer}
    </span>
  );
}
