import type { StateStorage } from "@hebbel/game-core";
import { useEffect, useState } from "react";
import { personalBest } from "../play/personal-best";
import { browserStorage, readState } from "../play/saved";

/**
 * The Hall of Fame section (P1-81, D-065 item 5): the personal best on this device
 * only, with the public board rendered as unavailable (D-065 item 6). The copy is
 * pinned to ops/design-brief-v9.md and docs/demo/hebbel-v9-design.html; the value is
 * derived from the stored player state by P1-79's helper, never from a payload or a
 * new storage key, and no network call is made.
 *
 * Like `LandingShare`, the section is rendered to static HTML by Astro and hydrated
 * with client:visible: the copy stays crawlable and the value fills in on the device.
 */

export const HALL_OF_FAME_HEADING = "Hall of Fame";

export const HALL_OF_FAME_LEDE =
  "Best finished runs on this set of seven prompts.";

/** The board's columns, from the design page's table head. */
export const HALL_OF_FAME_COLUMNS: readonly string[] = [
  "Rank",
  "Player",
  "Score",
];

/** The board's only row while public rankings are unwired (B-19, the B-05 class: the live
 *  site is not a preview, so the line says what is true — the rankings are not there yet). */
export const HALL_OF_FAME_BOARD_UNAVAILABLE =
  "Public rankings are not available yet.";

export const HALL_OF_FAME_PERSONAL_LABEL = "Personal best on this device";

/** The personal line when no finished run is stored on this device. */
export const HALL_OF_FAME_NO_RUN = "Finish a run to set your first score.";

/** The design page's value before hydration fills it in. */
export const HALL_OF_FAME_PENDING = "—";

/** The run maximum: seven Frontier answers, as in the HUD and the recap. */
const RUN_MAX_POINTS = 700;

/** "{score} / 700" once a finished run exists, the invite when none does. A stored zero is a run. */
export function personalBestLine(best: number | null): string {
  return best === null ? HALL_OF_FAME_NO_RUN : `${best} / ${RUN_MAX_POINTS}`;
}

/**
 * Reads this device's stored state and derives the line. A corrupt or missing state
 * reads as no run and never throws (the storage reader and P1-79's helper are both
 * total).
 */
export function readPersonalBestLine(storage: StateStorage): string {
  return personalBestLine(personalBest(readState(storage)).best);
}

/** The board table and the personal line, styled after the design page's rules. */
const boardStyle = {
  borderCollapse: "collapse",
  width: "100%",
  textAlign: "left",
} as const;

const cellStyle = {
  borderBottom: "1px solid var(--color-hb-line)",
  padding: "var(--hb-space-12) var(--hb-space-8)",
} as const;

const headStyle = {
  color: "var(--color-hb-cyan)",
  background: "var(--color-hb-panel)",
} as const;

const personalStyle = {
  display: "flex",
  justifyContent: "space-between",
  gap: "var(--hb-space-16)",
  maxWidth: "none",
  margin: "var(--hb-space-16) 0 0",
  padding: "var(--hb-space-12)",
  background: "var(--color-hb-panel)",
  borderLeft: "2px solid var(--color-hb-green)",
} as const;

/**
 * The Hall of Fame section. Hydrated with client:visible; until then the personal
 * line shows the pending dash, so the served markup carries no value.
 */
export default function HallOfFame({
  headingLevel = 2,
}: {
  /** 1 on its own page (UI v2 stage 2), 2 when it sits under another heading. */
  headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  const [line, setLine] = useState(HALL_OF_FAME_PENDING);
  useEffect(() => {
    setLine(readPersonalBestLine(browserStorage()));
  }, []);
  return (
    <div className="hb-landing">
      <section
        className="hb-landing-section"
        id="hall-of-fame"
        aria-labelledby="hb-hof-heading"
      >
        <Heading id="hb-hof-heading">{HALL_OF_FAME_HEADING}</Heading>
        <p className="hb-landing-lede">{HALL_OF_FAME_LEDE}</p>
        <table style={boardStyle}>
          <thead style={headStyle}>
            <tr>
              {HALL_OF_FAME_COLUMNS.map((c) => (
                <th key={c} scope="col" style={cellStyle}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={HALL_OF_FAME_COLUMNS.length} style={cellStyle}>
                {HALL_OF_FAME_BOARD_UNAVAILABLE}
              </td>
            </tr>
          </tbody>
        </table>
        <p style={personalStyle}>
          <span>{HALL_OF_FAME_PERSONAL_LABEL}</span>
          <strong style={{ color: "var(--color-hb-green)" }}>{line}</strong>
        </p>
      </section>
    </div>
  );
}
