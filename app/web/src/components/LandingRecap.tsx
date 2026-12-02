import { TIERS, type TierId } from "@hebbel/contracts";
import type { StateStorage } from "@hebbel/game-core";
import { useEffect, useState } from "react";
import { personalBest } from "../play/personal-best";
import { Strip } from "../play/ShareSection";
import { browserStorage, readState } from "../play/saved";
import { RUN_MAX, shareCharge } from "./share-text";

/**
 * The run recap section of the landing page (P1-80, D-065 item 5): the last finished
 * run from the stored history, in the design page's #recap frame. Hydrated with
 * client:visible like the old share section; Astro renders the HTML on the server,
 * so the empty-state copy stays crawlable.
 *
 * It shows tiers and points only: the stored history keeps no answers, so there is
 * no View answers here (that stays in the in-game recap). The value is derived from
 * the stored player state by P1-79's helper, never from a payload or a new storage
 * key, and no network call is made.
 */

export const RECAP_HEADING = "Run recap";

/** The empty state, the design page's #recEmpty line. */
export const RECAP_EMPTY =
  "Finish a run to see your score and all seven rounds.";

export const RECAP_RUN_LABEL = "Training complete";

export const RECAP_CHARGE_PREFIX = "Pixel charge";

export const RECAP_SIGNAL_LABEL = "Your signal";

/** The last finished run as the recap shows it: tiers and points, never answers. */
export interface RecapRun {
  /** The run's points total, the display-only score (D-067b). */
  score: number;
  /** The score as a percentage of 700, as the HUD and share text show it. */
  charge: number;
  /** One entry per round in play order: the tier, or "timeout" (signal lost). */
  tiles: readonly (TierId | "timeout")[];
}

/**
 * Reads the last finished run from a player state. Null when none is recorded;
 * a corrupt or missing state reads as no run and never throws (the storage reader
 * and P1-79's helper are both total).
 */
export function lastRun(state: unknown): RecapRun | null {
  const last = personalBest(state).last;
  if (!last) return null;
  return {
    score: last.points,
    charge: shareCharge(last.points),
    tiles: last.tiers.map((tier, i) =>
      last.timedOut[i] ? ("timeout" as const) : tier,
    ),
  };
}

/** Reads this device's stored state and derives the run. */
export function readLastRun(storage: StateStorage): RecapRun | null {
  return lastRun(readState(storage));
}

/** The design page's .rec-frame: the filled recap, tiers and points only. */
export function RecapFrame({ run }: { run: RecapRun }) {
  return (
    <div className="hb-rec-frame">
      <div className="hb-rec-data">
        <p className="hb-rec-run-label">{RECAP_RUN_LABEL}</p>
        <p className="hb-rec-score">
          {run.score}
          <small> / {RUN_MAX}</small>
        </p>
        <p className="hb-rec-chg">
          {RECAP_CHARGE_PREFIX} · {run.charge}%
        </p>
        <p className="hb-rec-label">{RECAP_SIGNAL_LABEL}</p>
        <Strip items={run.tiles} label="Results by round" />
      </div>
    </div>
  );
}

/**
 * The recap section. Until hydration the section shows the empty state, so the
 * served markup carries no player data; on the device it swaps to the last run.
 */
export default function LandingRecap() {
  const [run, setRun] = useState<RecapRun | null>(null);
  useEffect(() => {
    setRun(readLastRun(browserStorage()));
  }, []);
  return (
    <div className="hb-landing">
      <section
        className="hb-landing-section"
        id="recap"
        aria-labelledby="hb-recap-heading"
      >
        <h2 id="hb-recap-heading">{RECAP_HEADING}</h2>
        {run ? (
          <RecapFrame run={run} />
        ) : (
          <p className="hb-landing-lede">{RECAP_EMPTY}</p>
        )}
      </section>
    </div>
  );
}
