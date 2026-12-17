/// <reference types="vite/client" />
import type { PlayerStateV1, TierId } from "@hebbel/contracts";
import type { ReactNode } from "react";
import { SoundButton } from "../components/Controls";
import { chargePercent } from "../components/Hud";
import { RUN_MAX } from "../components/share-text";
import type { EpochEndSnapshot, StripItem } from "../game/session";
import DayStats, { type DayStatsProps } from "../stats/DayStats";
import { personalBest, recordLine } from "./personal-best";
import {
  ChallengeCompare,
  recapAnswers,
  type ShareDeps,
  ShareSection,
  Strip,
} from "./ShareSection";
import "./end.css";

/**
 * The result and recap screens (UI v2 stage 4, docs/ui-spec-v1.md "Screens"). Both are one
 * layer over the dimmed scene with the same top bar as home: the Hebbel mark on the left (the
 * recap adds a back arrow before it), Menu and sound on the right. The panel under the bar
 * scrolls inside itself when it is taller than the screen, never the page behind it.
 */

export const RESULT_KICKER = "Training complete";
export const VIEW_RECAP_LABEL = "View recap";
export const HOME_LABEL = "Home";
export const BACK_TO_RESULT_LABEL = "Back to result";

type SoundSwitch = { on: boolean; onChange(on: boolean): void };

/** The run's final picture, from the epoch-end share data: the last round, timeout aware. */
export function finalPicture(share: EpochEndSnapshot["share"]): {
  tier: TierId;
  timedOut: boolean;
  stage: EpochEndSnapshot["share"]["stage"];
} {
  const last = share.tiers.length - 1;
  return {
    tier: share.tiers[last] ?? "hall",
    timedOut: share.timedOut[last] === true,
    stage: share.stage,
  };
}

function TopBar({
  menu,
  sound,
  back,
}: {
  menu: ReactNode;
  sound?: SoundSwitch | undefined;
  back?: { onBack(): void } | undefined;
}) {
  const base = import.meta.env.BASE_URL;
  return (
    <header className="hb-sitebar hb-endbar">
      <div className="hb-endbarleft">
        {back ? (
          <button
            type="button"
            className="hb-btn hb-k-icon"
            aria-label={BACK_TO_RESULT_LABEL}
            title={BACK_TO_RESULT_LABEL}
            onClick={back.onBack}
          >
            <span aria-hidden="true">←</span>
          </button>
        ) : null}
        <a className="hb-brand" href={base} aria-label="Hebbel home">
          <span className="hb-brandmark" aria-hidden="true" />
          Hebbel
        </a>
      </div>
      <nav className="hb-sitenav" aria-label="Game">
        {menu}
        {sound ? <SoundButton on={sound.on} onChange={sound.onChange} /> : null}
      </nav>
    </header>
  );
}

/** The score block both screens share: the score, the pixel charge and its bar. */
export function ScoreBlock({
  score,
  children,
}: {
  score: number;
  children?: ReactNode;
}) {
  const charge = chargePercent(score);
  return (
    <div className="hb-scoreblock">
      <p className="hb-kicker">{RESULT_KICKER}</p>
      <p className="hb-score">
        {score}
        <small> / {RUN_MAX}</small>
      </p>
      <p className="hb-charge">Pixel charge · {charge}%</p>
      <div className="hb-chargebar" aria-hidden="true">
        <span style={{ width: `${charge}%` }} />
      </div>
      {children}
    </div>
  );
}

export interface ResultScreenProps {
  score: number;
  strip: readonly StripItem[];
  menu: ReactNode;
  sound?: SoundSwitch | undefined;
  onRecap(): void;
  onHome(): void;
}

/** The result: the score, the pixel charge, the seven tiers, one primary and Home. */
export function ResultScreen({
  score,
  strip,
  menu,
  sound,
  onRecap,
  onHome,
}: ResultScreenProps) {
  return (
    <div className="hb-endlayer" data-screen="result">
      <TopBar menu={menu} sound={sound} />
      <main className="hb-endmain">
        <section className="hb-endpanel" aria-label="Result">
          <div className="hb-endbody">
            <ScoreBlock score={score} />
            <Strip items={strip} label="Your signal" />
          </div>
          <div className="hb-endactions">
            <button
              type="button"
              className="hb-btn hb-k-primary"
              onClick={onRecap}
            >
              {VIEW_RECAP_LABEL}
            </button>
            <button
              type="button"
              className="hb-btn hb-k-secondary"
              onClick={onHome}
            >
              {HOME_LABEL}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

export interface RecapScreenProps {
  share: EpochEndSnapshot["share"];
  dayId: string;
  strip: readonly StripItem[];
  deps?: ShareDeps | undefined;
  stored?: PlayerStateV1 | null | undefined;
  menu: ReactNode;
  sound?: SoundSwitch | undefined;
  /** Test seams for the stats block: a stub loader, or a seeded state. */
  stats?: Pick<DayStatsProps, "load" | "initial" | "delayMs"> | undefined;
  onBackToResult(): void;
  onHome(): void;
  onHallOfFame(): void;
}

/**
 * The recap: the score block, the personal best line, the day stats, the signal strip, the share picture,
 * Copy result, Challenge a friend, the answers list (open) and Home, with Hall of Fame as a
 * quiet link. The copy and the private answers are the ones the share section carries.
 */
export function RecapScreen({
  share,
  dayId,
  strip,
  deps,
  stored,
  menu,
  sound,
  stats,
  onBackToResult,
  onHome,
  onHallOfFame,
}: RecapScreenProps) {
  const score = share.points;
  const line = recordLine(score, personalBest(stored));
  const home = (
    <button type="button" className="hb-btn hb-k-secondary" onClick={onHome}>
      {HOME_LABEL}
    </button>
  );
  return (
    <div className="hb-endlayer" data-screen="recap">
      <TopBar menu={menu} sound={sound} back={{ onBack: onBackToResult }} />
      <main className="hb-endmain">
        <section className="hb-endpanel hb-recap" aria-label="Run recap">
          <ScoreBlock score={score}>
            {line ? (
              <p className="hb-recordline" role="status">
                {line}
              </p>
            ) : null}
          </ScoreBlock>
          {/* The flagged static demo has no stats endpoint: the block stays out of it. */}
          {import.meta.env.PUBLIC_STATIC_DEMO === "1" ? null : (
            <DayStats
              dayId={dayId}
              sessionId={stored?.sessionId}
              points={score}
              {...stats}
            />
          )}
          {deps ? (
            <>
              <ChallengeCompare
                challenge={deps.challenge}
                tiers={share.tiers}
                dayId={dayId}
              />
              <ShareSection
                deps={deps}
                input={{
                  dayId,
                  points: score,
                  tiers: share.tiers,
                  strip,
                  picture: finalPicture(share),
                }}
                answers={recapAnswers(stored?.today?.results)}
                onHallOfFame={onHallOfFame}
                exit={home}
              />
            </>
          ) : (
            <div className="hb-shareactions">{home}</div>
          )}
        </section>
      </main>
    </div>
  );
}
