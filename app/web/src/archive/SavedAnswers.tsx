import type { PlayerStateV1, TierId } from "@hebbel/contracts";
import type { StateStorage } from "@hebbel/game-core";
import { useEffect, useState } from "react";
import { Strip } from "../play/ShareSection";
import { browserStorage, readState } from "../play/saved";

/**
 * The player's own run on a closed day's archive page (P2-49): read from this
 * device's stored player state for that day id, never from the network. The stored
 * history keeps tiers and points only — no answer text (ADR-012; the same rule the
 * run recap follows) — so the section shows the seven round results beside the day's
 * top answers. Read-only: nothing here writes player state, and no new storage key
 * is read.
 *
 * Until hydration the island renders nothing, so the served HTML carries no player
 * data. After hydration a device with no saved run for that day gets one calm line
 * instead of a section (P2-68): the day's answers reveal only to a device that played
 * it, and this is the page's single note saying so. Never an empty "you answered nothing".
 */

export const SAVED_HEADING = "Your run on this device";

export const SAVED_POINTS_SUFFIX = "points in total.";

/** The one line an unplayed device sees, once per page, in place of the run and the answers. */
export const UNPLAYED_LINE = "Answers reveal after you've played this day.";

/** One stored finished day, the shape the player-state contract keeps. */
type DayRecord = PlayerStateV1["history"][number];

/**
 * The stored record for one day id. Null when the state has no finished run for it:
 * a day the player did not finish on this device leaves no record, so it shows
 * nothing.
 */
export function findSavedDay(
  state: PlayerStateV1 | null,
  dayId: string,
): DayRecord | null {
  return state?.history.find((r) => r.dayId === dayId) ?? null;
}

/** Reads this device's stored state and picks the day's record. Never throws. */
export function readSavedDay(
  storage: StateStorage,
  dayId: string,
): DayRecord | null {
  return findSavedDay(readState(storage), dayId);
}

/** The record's seven rounds as strip tiles: the tier, or a timeout. */
export function savedTiles(record: DayRecord): readonly (TierId | "timeout")[] {
  return record.tiers.map((tier, i) =>
    record.timedOut[i] === true ? ("timeout" as const) : tier,
  );
}

/** The filled section: the seven tiles in play order and the run's points. */
export function SavedFrame({ record }: { record: DayRecord }) {
  return (
    <>
      <Strip items={savedTiles(record)} label="Your results by round" />
      <p className="hb-saved-points">
        {record.points} {SAVED_POINTS_SUFFIX}
      </p>
    </>
  );
}

/** The two read states: the filled section, or the one calm line. */
export function SavedView({ record }: { record: DayRecord | null }) {
  if (!record) return <p className="hb-saved-note">{UNPLAYED_LINE}</p>;
  return (
    <section className="hb-saved" aria-label={SAVED_HEADING}>
      <h2>{SAVED_HEADING}</h2>
      <SavedFrame record={record} />
    </section>
  );
}

/**
 * The slot under the h1. Renders nothing until hydration has read the device; then the
 * section for a played day, or the unplayed line.
 */
export default function SavedAnswers({ dayId }: { dayId: string }) {
  const [read, setRead] = useState<{ record: DayRecord | null } | null>(null);
  useEffect(() => {
    setRead({ record: readSavedDay(browserStorage(), dayId) });
  }, [dayId]);
  if (!read) return null;
  return <SavedView record={read.record} />;
}
