import { type RoundInProgress, TIERS, type TierId } from "@hebbel/contracts";
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { type CopyState, ShareCardView } from "../components/ShareCard";
import {
  EMPTY_GLYPH,
  TIMEOUT_GLYPH,
  tileLabel,
} from "../components/share-text";
import { isTierId } from "../components/tiers";
import type { StripItem } from "../game/session";
import {
  buildChallengeLink,
  type ChallengeState,
  compareRuns,
  INVALID_CHALLENGE_NOTE,
} from "./challenge";
import type { ShareEnv } from "./share-env";
import {
  INITIAL_SHARE_STATE,
  ShareModel,
  type ShareState,
} from "./share-model";
import type { SharePictureSpec } from "./share-picture";

export interface ShareDeps {
  challenge: ChallengeState;
  env: ShareEnv;
  /** This page without its fragment, e.g. origin plus path. */
  linkBase: string;
  /**
   * Draws the share picture for a spec (B-20): the mascot on its own, never the live scene.
   * May reject; the card then shows its plain no-picture line.
   */
  loadSnapshot: (spec: SharePictureSpec) => Promise<Blob>;
}

export interface ShareSectionInput {
  dayId: string;
  /** The run score, the display-only points total (D-067b). */
  points: number;
  /** The seven result tiers, timeouts as "hall" (the share text and the link). */
  tiers: readonly TierId[];
  /** The strip as the HUD shows it, timeouts marked. */
  strip: readonly StripItem[];
  /** What the share picture draws: the final tier, a timeout flag and the mascot stage. */
  picture: SharePictureSpec;
}

export const MANUAL_HINT = "Press and hold to copy.";
/** Shown when the picture could not be made (B-17): plain, and says what still works. */
export const PICTURE_FAILED_NOTE =
  "The picture could not be made. Copy result still works.";

const IDLE_STORE = {
  subscribe: () => () => {},
  getState: (): ShareState => INITIAL_SHARE_STATE,
};

/** The Hall of Fame page (UI v2 stage 2), relative to the base URL. */
export const HALL_OF_FAME_PAGE = "hall-of-fame/";
/** The Hall of Fame link: its own page, base-path aware for the static demo. */
export const HALL_OF_FAME_HREF = `${import.meta.env.BASE_URL}${HALL_OF_FAME_PAGE}`;

/** A strip of seven small squares, drawn from the strip items only. */
export function Strip({
  items,
  label,
}: {
  items: readonly StripItem[];
  label: string;
}) {
  return (
    <ol className="hb-strip" aria-label={label}>
      {Array.from({ length: 7 }, (_, i) => {
        const t = items[i];
        const tier = isTierId(t) ? TIERS[t] : null;
        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven slots
            key={i}
            className="hb-sq"
            data-filled={tier ? "true" : "false"}
            data-lost={t === "timeout" ? "true" : undefined}
            style={tier ? { background: tier.color } : undefined}
            aria-label={tileLabel(i + 1, t)}
          >
            <span aria-hidden="true">
              {tier
                ? tier.glyph
                : t === "timeout"
                  ? TIMEOUT_GLYPH
                  : EMPTY_GLYPH}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** One row of the private answers list, from the round just played. */
export type RecapAnswer =
  | { kind: "scored"; text: string | null; tier: TierId; points: number }
  | { kind: "timeout" }
  | { kind: "none" };

/** Maps the stored round's results to the private list. Never throws on a missing round. */
export function recapAnswers(
  results: RoundInProgress["results"] | undefined | null,
): RecapAnswer[] {
  if (!results) return [];
  return results.map((r) => {
    if (r === null) return { kind: "none" } as const;
    if ("timedOut" in r) return { kind: "timeout" } as const;
    return {
      kind: "scored",
      text: r.display,
      tier: r.tier,
      points: r.points,
    } as const;
  });
}

/** The private line for one answer: the answer only on the player's own screen. */
export function answerLine(a: RecapAnswer): string {
  if (a.kind === "timeout") return "Signal lost · 0 pts";
  if (a.kind === "none") return "Not answered";
  const tier = TIERS[a.tier];
  return a.text
    ? `${a.text} · ${tier.name} · ${a.points} pts`
    : `${tier.name} · ${a.points} pts`;
}

/** Shown on the intro when a challenge link was opened (the recipient screen). */
export function ChallengeIntro({
  challenge,
  dayId,
  linkBase,
}: {
  challenge: ChallengeState;
  /** The player's day, so the line can say whether the prompts match. */
  dayId: string;
  /** This page without its fragment: Home leaves the broken link behind. */
  linkBase: string;
}) {
  if (challenge.status === "invalid") {
    return (
      <div className="hb-challenge">
        <p className="hb-note" role="status">
          {INVALID_CHALLENGE_NOTE}
        </p>
        <a className="hb-btn hb-k-secondary" href={linkBase}>
          Home
        </a>
      </div>
    );
  }
  if (challenge.status !== "ok") return null;
  // The payload carries no name (the frozen contract): the intro stays nameless.
  const sameDay = challenge.dayId === dayId;
  return (
    <div className="hb-challenge">
      <p className="hb-hint" role="status">
        A friend scored {challenge.points}. Can you beat it?
      </p>
      <p className="hb-note">
        {sameDay
          ? "Same seven prompts. Same time limit."
          : "A different day, so the prompts differ."}
      </p>
      <Strip items={challenge.tiers} label="The challenger's seven tiers" />
    </div>
  );
}

const OUTCOME_TEXT = {
  ahead: (difference: number) => `You beat the challenge. +${difference} pts`,
  level: () => "You tied the challenge.",
  behind: (difference: number) => `${difference} pts short.`,
} as const;

export function ChallengeCompare({
  challenge,
  tiers,
  dayId,
}: {
  challenge: ChallengeState;
  tiers: readonly TierId[];
  dayId: string;
}) {
  if (challenge.status !== "ok") return null;
  const cmp = compareRuns(tiers, challenge, dayId);
  if (!cmp) return null;
  const difference = Math.abs(cmp.minePoints - cmp.theirPoints);
  return (
    <section className="hb-challenge" aria-label="Challenge result">
      <p className="hb-hint" role="status">
        {OUTCOME_TEXT[cmp.outcome](difference)}
      </p>
      <Strip items={challenge.tiers} label="The challenger's seven tiers" />
      {cmp.sameDay ? (
        ""
      ) : (
        <p className="hb-note">A different day, so the prompts differ.</p>
      )}
    </section>
  );
}

function ManualField({ value, label }: { value: string; label: string }) {
  return (
    <div className="hb-manual">
      <label className="hb-note">
        {label} {MANUAL_HINT}
        <textarea
          className="hb-copyfield"
          readOnly
          rows={3}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
    </div>
  );
}

/** The pure markup, so tests can render any state. */
export function ShareSectionView({
  input,
  deps,
  state,
  answers,
  onCopyText,
  onCopyLink,
  onHallOfFame,
  exit,
}: {
  input: ShareSectionInput;
  deps: ShareDeps;
  state: ShareState;
  answers: readonly RecapAnswer[];
  onCopyText: (text: string) => Promise<void>;
  onCopyLink: () => void;
  /**
   * The Hall of Fame exit (P1-112): ends the playing state and lands the page on the
   * anchor. Left out, the link stays a plain anchor, as on the design page.
   */
  onHallOfFame?: () => void;
  /**
   * The recap's Back to title action (B-01), rendered beside the Hall of Fame link so
   * the two exits share one row and the fitted card keeps every action in the first
   * screen. Left out, the link stands alone.
   */
  exit?: ReactNode;
}) {
  const link = buildChallengeLink(deps.linkBase, input.dayId, input.tiers);
  const src = state.picture.status === "ready" ? state.picture.src : undefined;
  const copyState: CopyState = state.text === "manual" ? "failed" : state.text;
  // The fragment navigation would scroll to a target the playing class hides and strand
  // the hash on a stranded screen; the view's exit ends the playing state first (P1-112).
  const hallOfFame =
    onHallOfFame === undefined
      ? {}
      : {
          onClick: (e: ReactMouseEvent<HTMLAnchorElement>) => {
            e.preventDefault();
            onHallOfFame();
          },
        };
  const notes = [
    state.picture.status === "none" ? PICTURE_FAILED_NOTE : "",
    state.link === "copied" ? "Challenge link copied." : "",
  ].filter(Boolean);
  return (
    <div className="hb-sharebox">
      <ShareCardView
        input={{ score: input.points, tiers: input.tiers }}
        state={copyState}
        onCopy={onCopyText}
        strip={input.strip}
        copyKind="primary"
        {...(src ? { snapshotSrc: src } : {})}
      />
      {notes.length > 0 ? (
        <p className="hb-note" role="status" aria-live="polite">
          {notes.join(" ")}
        </p>
      ) : null}
      {link ? (
        <div className="hb-sharechallenge">
          <p className="hb-note">
            Set a score to beat · {input.points} pts. Your friend gets the same
            seven prompts.
          </p>
          <button
            type="button"
            className="hb-btn hb-k-secondary"
            onClick={onCopyLink}
          >
            Challenge a friend
          </button>
          {state.link !== "idle" ? (
            <button
              type="button"
              className="hb-btn hb-k-secondary"
              onClick={onCopyLink}
            >
              Copy challenge link
            </button>
          ) : null}
        </div>
      ) : null}
      {state.link === "manual" && link ? (
        <ManualField value={link} label="Copy didn't work here." />
      ) : null}
      {answers.length > 0 ? (
        // Open by default (UI v2 stage 4): the player's own answers are on screen at once,
        // and the recap panel scrolls to them. No scroll-into-view: the list is already there.
        <details className="hb-private" open>
          <summary>View answers</summary>
          <ol>
            {answers.map((a, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven slots
              <li key={i}>{answerLine(a)}</li>
            ))}
          </ol>
        </details>
      ) : null}
      <div className="hb-shareactions">{exit}</div>
      <a
        className="hb-k-quiet hb-halllink"
        href={HALL_OF_FAME_HREF}
        {...hallOfFame}
      >
        View Hall of Fame
      </a>
    </div>
  );
}

/** The recap's share and challenge block: copy with fallbacks and the challenge link. */
export function ShareSection({
  input,
  deps,
  answers,
  onHallOfFame,
  exit,
}: {
  input: ShareSectionInput;
  deps: ShareDeps;
  answers: readonly RecapAnswer[];
  /** The Hall of Fame exit (P1-112), handed to the link. Left out, it is a plain anchor. */
  onHallOfFame?: () => void;
  /** The recap's Back to title action (B-01), rendered beside the link. */
  exit?: ReactNode;
}) {
  const [model, setModel] = useState<ShareModel | null>(null);
  // Keyed on the spec's parts, not the object, so a re-render never retakes the picture.
  const { tier, timedOut, stage } = input.picture;
  const { env, loadSnapshot } = deps;
  useEffect(() => {
    const m = new ShareModel({
      env,
      loadSnapshot: () => loadSnapshot({ tier, timedOut, stage }),
    });
    setModel(m);
    void m.takeSnapshot();
    return () => m.dispose();
  }, [env, loadSnapshot, tier, timedOut, stage]);
  const store = model ?? IDLE_STORE;
  const state = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
  const link = buildChallengeLink(deps.linkBase, input.dayId, input.tiers);
  return (
    <ShareSectionView
      input={input}
      deps={deps}
      state={state}
      answers={answers}
      onCopyText={async (t) => {
        await model?.copyText(t);
      }}
      onCopyLink={() => {
        if (model && link) void model.copyLink(link);
      }}
      onHallOfFame={onHallOfFame}
      exit={exit}
    />
  );
}
