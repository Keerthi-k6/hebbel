import { useEffect, useState } from "react";
// Type-only on purpose: a value import would pull the page module, and its eager day-file
// glob, into the browser bundle. The page hands this island links it already checked.
import type { ArchiveAnswer } from "../pages/_archive";
import { browserStorage } from "../play/saved";
import { shareLine } from "../stats/DayStats";
import { readSavedDay } from "./SavedAnswers";

/**
 * One prompt's answers on a closed day's archive page (P2-68). The list shows only on a
 * device that finished that day while it was live: the same stored-history read the
 * saved-run section uses (`readSavedDay`), never the network. Read-only: nothing here
 * writes player state.
 *
 * Until hydration the island renders nothing, so the served HTML never carries an answer,
 * with or without JS. An unplayed device gets nothing here either: the page's one calm
 * line lives in `SavedAnswers`, so it never repeats per prompt.
 *
 * Honest level (decision e): the answers still travel as island props in the page source,
 * so this stops casual spoilers, not a reader of the source. Closed-day answers are public
 * by design (ADR-014).
 */

/** True when this device has a finished run for the day: the one played check. */
export function hasPlayedDay(
  storage: Parameters<typeof readSavedDay>[0],
  dayId: string,
): boolean {
  return readSavedDay(storage, dayId) !== null;
}

/** Only http and https links render; the page also filters through `safeSourceUrl`. */
export function isHttpUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

const escapeRe = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * True when the explanation names one of the prompt's answers (whole-word, ignoring case).
 * Such an explanation would spoil the answer on its own, so the page gates it with the list.
 */
export function explanationQuotesAnswer(
  explanation: string | undefined,
  answers: readonly Pick<ArchiveAnswer, "display">[],
): boolean {
  if (!explanation) return false;
  return answers.some(
    (a) =>
      a.display.trim() !== "" &&
      new RegExp(
        `(?<![\\p{L}\\p{N}])${escapeRe(a.display.trim())}(?![\\p{L}\\p{N}])`,
        "iu",
      ).test(explanation),
  );
}

/** The revealed list, with the markup the page rendered statically before. Text only. */
export function AnswersFrame({
  answers,
  explanation,
}: {
  answers: readonly ArchiveAnswer[];
  explanation?: string | undefined;
}) {
  return (
    <>
      {explanation ? <p className="hb-answers-why">{explanation}</p> : null}
      <ol className="hb-answers">
        {answers.map((a) => (
          <li key={a.display}>
            {a.display}
            {a.gem ? " (rare gem)" : ""}, {shareLine(a.estShare * 100)}
            {isHttpUrl(a.sourceUrl) ? (
              <p>
                <a href={a.sourceUrl} rel="noopener noreferrer">
                  Source
                </a>
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </>
  );
}

/** The reveal decision as a view: the list when played, nothing when not. */
export function AnswersView({
  played,
  answers,
  explanation,
}: {
  played: boolean;
  answers: readonly ArchiveAnswer[];
  explanation?: string | undefined;
}) {
  if (!played) return null;
  return <AnswersFrame answers={answers} explanation={explanation} />;
}

export default function ArchiveAnswers({
  dayId,
  answers,
  explanation,
}: {
  dayId: string;
  answers: readonly ArchiveAnswer[];
  /** Set only when the explanation quotes an answer, so it reveals with the list. */
  explanation?: string | undefined;
}) {
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    setPlayed(hasPlayedDay(browserStorage(), dayId));
  }, [dayId]);
  return (
    <AnswersView played={played} answers={answers} explanation={explanation} />
  );
}
