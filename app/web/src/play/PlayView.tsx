import {
  MAX_ANSWER_LENGTH,
  type PlayerStateV1,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import {
  DEFAULT_SETTINGS,
  type LoadNotice,
  type StateStorage,
} from "@hebbel/game-core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  Controls,
  FloatingLayout,
  GameMenu,
  HebbelRoot,
  Hud,
  InputBar,
  PromptCard,
  ResultAnnouncer,
  ResultCard,
  type ResultCardData,
  TitleBoardFade,
  TitleScreen,
} from "../components";
import { chargePercent } from "../components/Hud";
import { RUN_MAX } from "../components/share-text";
import type {
  JudgingSnapshot,
  NoSignalSnapshot,
  PromptSnapshot,
  SessionSnapshot,
  Settings,
} from "../game/session";
import { noSignalMessage } from "../game/session";
import type { DirectorView } from "./director";
import { personalBest, recordLine } from "./personal-best";
import {
  ChallengeCompare,
  ChallengeIntro,
  HALL_OF_FAME_HREF,
  recapAnswers,
  type ShareDeps,
  ShareSection,
} from "./ShareSection";
import { browserStorage, readState, sumPoints } from "./saved";
import "./title.css";

export interface PlayActions {
  start(): void;
  /**
   * Home (D-118): the title screen, the target of every way out of the recap.
   * Wired to controller.toTitle.
   */
  title(): void;
  /** The finished day's result screen (B-12). Wired to controller.showResult. */
  result(): void;
  /** Opens the finished day's recap by choice (D-118). Wired to controller.showRecap. */
  recap(): void;
  next(): void;
  submit(text: string): void;
  retry(): void;
  /**
   * Dismisses the suggested answer (the brief's "Keep editing", contract change 6),
   * wired to controller.dismissSuggestion. Left out, the view hides the line for the
   * current suggestion only; the controller still drops it on the next send.
   */
  dismissSuggestion?(): void;
  skip(): void;
  replay(): void;
  settings(patch: Partial<Settings>): void;
}

/**
 * The sound style, held by the audio module under its own storage key (P1-58). The on/off
 * switch needs no entry here: it is `settings.sound`, written through `actions.settings`.
 */
export interface SoundControls {
  style: string;
  onStyleChange(style: string): void;
}

export const NOTICE_TEXT: Record<LoadNotice, string> = {
  none: "",
  "new-player": "",
  "cache-rebuilt": "",
  "corrupt-reset":
    "Your saved progress couldn't be read, so you're starting fresh. A copy was kept.",
  "corrupt-unsaved":
    "Your saved progress couldn't be read and no copy could be kept. This session won't be saved.",
};

export const STORAGE_NOTE = "Progress can't be saved in this browser.";
export const INPUT_ERRORS = {
  empty: "Type an answer first.",
  too_long: `Keep it to ${MAX_ANSWER_LENGTH} characters.`,
} as const;

/**
 * The brief's first-run caption (D-085): one short line on the first arrival of a first
 * run, never later. The director says when (view.arrivalCaption); this is the copy.
 * It is plain text with no animation of its own, so Reduce effects has no motion to
 * remove, and it never blocks interaction: a status line in the dock, like the notes.
 */
export const FIRST_RUN_CAPTION = "Connection saved.";

/**
 * The leave round confirmation (P1-77, the planner's copy in D-082). It is asked only when
 * a prompt is in flight and its clock keeps running; between prompts the title shows Resume
 * and no confirmation is needed. The brief's "Your current run will be lost" line is not
 * used: progress saves per prompt, so it would be false.
 */
export const LEAVE_CONFIRM_TEXT = "Leave this round? The clock keeps running.";
export const LEAVE_KEEP_LABEL = "Keep playing";
export const LEAVE_LEAVE_LABEL = "Leave round";

/**
 * What a tap on Back to title runs while a round is live: the confirmation, not the leave.
 * Between prompts (or with no run under way) the leave happens at once. Exported for the
 * component test: the static markup cannot click.
 */
export function onLeaveRequest(
  roundLive: boolean,
  ask: () => void,
  leave: () => void,
): void {
  if (roundLive) ask();
  else leave();
}

/**
 * What an answer to the confirmation runs (P1-112). The two answers are complete: Keep
 * playing closes the dialog and re-pushes the game entry (D-094); Leave round closes it
 * and leaves, with no push of its own. The old wiring handed the keep answer to both
 * buttons, so Leave round pushed a fresh marked entry that defeated the marker guard.
 * Exported for the component test.
 */
export function leaveAnswer(
  keep: boolean,
  onKeep: () => void,
  onLeave: () => void,
): void {
  (keep ? onKeep : onLeave)();
}

/**
 * Browser back during play (D-094). Begin training pushes one history entry marked as the
 * game screen; a popstate then never leaves the site from inside a run. The entry carries
 * both a state marker and the #play hash, so a plain #play deep link (no marker, no run)
 * is not mistaken for the game screen: the view renders from the session phase alone.
 */
export const PLAY_HASH = "#play";
export const PLAY_STATE = { hebbel: "play" } as const;

/** True when a history entry carries the game marker. */
export function isPlayState(state: unknown): boolean {
  return (
    typeof state === "object" &&
    state !== null &&
    (state as { hebbel?: unknown }).hebbel === "play"
  );
}

/** The slice of History the helpers need, so tests can pass a fake. */
export interface PlayHistory {
  readonly state: unknown;
  pushState(data: unknown, unused: string, url?: string | null): void;
  replaceState(data: unknown, unused: string, url?: string | null): void;
}

/** Pushes the game entry unless the current entry already carries the marker. */
export function pushPlayEntry(history: PlayHistory): void {
  if (isPlayState(history.state)) return;
  history.pushState(PLAY_STATE, "", PLAY_HASH);
}

/** The URL hashes of the screens a finished day offers by choice (B-12). */
export const RESULT_HASH = "#result";
export const RECAP_HASH = "#recap";

/**
 * Pushes a game entry for a screen reached by choice — the result screen or the recap
 * (B-12) — unless the current entry already carries the game marker. The push is what
 * lets the browser back step recap to result to home: each screen sits on its own
 * entry, and the popstate handler renders the screen the chain asks for.
 */
export function pushScreenEntry(history: PlayHistory, hash: string): void {
  if (isPlayState(history.state)) return;
  history.pushState(PLAY_STATE, "", hash);
}

/**
 * Clears the game entry when the view goes home by choice (D-118): the Home button
 * rewrites the current entry to the plain page, so the URL stops claiming a run is on
 * screen. The browser back needs no call: its popstate already consumed the entry.
 */
export function clearPlayEntry(history: PlayHistory, url: string): void {
  history.replaceState(null, "", url);
}

/** What a popstate does, from the phase and whether a menu dialog is open (D-094). */
export type PopAction =
  | "closeDialog"
  | "confirm"
  | "leave"
  | "result"
  | "home"
  | "none";

/**
 * The popstate decision. An open menu dialog closes first (and the entry is pushed again,
 * so the game keeps its place). A live round asks the leave confirmation (P1-77's copy);
 * the mid-run result screens return to the hero directly. The end screens step the chain
 * of B-12: back on the recap shows the result screen, back on the result screen goes
 * home — the title screen is always the chain's end, never a re-entered finished day.
 * On the hero a normal back leaves the site as usual, so the intro is never intercepted.
 */
export function popstateAction(
  phase: SessionSnapshot["phase"],
  dialogOpen: boolean,
): PopAction {
  if (dialogOpen) return "closeDialog";
  switch (phase) {
    case "prompt":
    case "judging":
    case "no_signal":
      return "confirm";
    case "scored":
    case "timeout":
    case "voided":
      return "leave";
    case "epoch_end":
      return "result";
    case "result":
      return "home";
    default:
      return "none";
  }
}

/** What the popstate handler can do, decided by runPopAction. */
export interface PopHandlers {
  closeDialog(): void;
  ask(): void;
  leave(): void;
  /** The recap's back (B-12): the finished day's result screen. */
  showResult(): void;
  /** Home (D-118): the title screen, the end of the back chain. */
  goHome(): void;
}

/**
 * Runs the popstate decision (D-094, D-118). From the recap the first back shows the
 * result screen and the second goes home; once the hero shows, a normal back leaves the
 * site as usual, so nothing is pushed or intercepted there. Exported for the component
 * test: the static markup cannot fire popstate.
 */
export function runPopAction(action: PopAction, h: PopHandlers): void {
  switch (action) {
    case "closeDialog":
      h.closeDialog();
      break;
    case "confirm":
      h.ask();
      break;
    case "leave":
      h.leave();
      break;
    case "result":
      h.showResult();
      break;
    case "home":
      h.goHome();
      break;
    default:
      break;
  }
}

/**
 * What a tap on "Send {suggestion}" runs (contract change 6; exported for the component
 * test, whose static markup cannot click). The suggestion goes into the field and is
 * submitted through the normal submit path: it consumes an attempt and the server scores
 * it as usual, so it may even come back no_signal.
 */
export function sendSuggestion(
  submit: (text: string) => void,
  setDraft: (text: string) => void,
  suggestion: string,
): void {
  setDraft(suggestion);
  submit(suggestion);
}

/**
 * What a tap on "Keep editing" runs (contract change 6; exported for the component test).
 * The controller drops the suggestion when the actions carry dismissSuggestion; otherwise
 * the line hides for this suggestion only. Either way the field keeps the player's text
 * and the focus goes back into it.
 */
export function keepEditing(
  dismiss: (() => void) | undefined,
  hide: () => void,
  focus: () => void,
): void {
  dismiss?.();
  hide();
  focus();
}

/**
 * The leave round dialog: a small glass dialog over the scene, not window.confirm. A native
 * dialog like the menu: showModal keeps focus inside, and Escape closes it, which answers
 * Keep playing. The round clock is never paused: no new pause behaviour is added (P1-77).
 */
export function LeaveConfirmDialog({
  open,
  onKeep,
  onLeave,
}: {
  open: boolean;
  /** The whole keep answer: closes the dialog and re-pushes the game entry (D-094). */
  onKeep(): void;
  /** The whole leave answer: closes the dialog and leaves, with no push (P1-112). */
  onLeave(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  if (!open) return null;
  // Escape closes the dialog natively, which answers Keep playing: the popstate that
  // opened the dialog consumed the game entry, so the close re-pushes it (D-094). The
  // buttons answer through the open state, which unmounts the dialog, so no close event
  // runs on their path.
  const keep = () => leaveAnswer(true, onKeep, onLeave);
  const go = () => leaveAnswer(false, onKeep, onLeave);
  return (
    <dialog
      ref={ref}
      className="hb-leaveconfirm hb-glass"
      aria-labelledby="hb-leave-heading"
      onClose={keep}
    >
      <h2 id="hb-leave-heading">{LEAVE_CONFIRM_TEXT}</h2>
      <div className="hb-leaverow">
        <button type="button" className="hb-btn hb-k-secondary" onClick={keep}>
          {LEAVE_KEEP_LABEL}
        </button>
        <button type="button" className="hb-btn hb-k-secondary" onClick={go}>
          {LEAVE_LEAVE_LABEL}
        </button>
      </div>
    </dialog>
  );
}

/** Body class while a run owns the viewport: the hero and the panels hide, the page locks (D-077 point 5). */
export const PLAYING_CLASS = "hb-playing";

/**
 * True while the game screen fills the viewport: every run phase, the recap included.
 * The title (intro) and the boot and error states leave the page to the hero and the
 * panels. The recap ends the playing state by going home (D-118): the session returns
 * to the intro, so no dismissal state exists.
 */
export function isPlayingPhase(phase: SessionSnapshot["phase"]): boolean {
  return phase !== "intro" && phase !== "loading" && phase !== "error";
}

/**
 * Lands the page on the Hall of Fame section (P1-112). It runs after the playing class
 * drops, so the panels are back and the scroll is unlocked; the scroll lands over the
 * scroll-to-top of the class drop. The section's id is the link's own target.
 */
export function landOnHallOfFame(doc: Document): void {
  doc.getElementById(HALL_OF_FAME_HREF.slice(1))?.scrollIntoView();
}

/**
 * The shell wiring (D-077): toggles the playing body class, and on the way back to the page
 * resets the scroll to the top, so the hero and the panels return at the hero (point 7).
 * The document is injectable so the test can run without a browser.
 */
export function applyPlaying(playing: boolean, doc: Document = document): void {
  doc.body.classList.toggle(PLAYING_CLASS, playing);
  if (!playing) doc.defaultView?.scrollTo(0, 0);
}

/** The loading panel (the brief's start state) and its boot flavour line. */
export const BOOT_TEXT = "Booting…";
export const BOOT_FLAVOUR = "Please provide one (1) thought.";
/** A temporary connection failure while scoring (the brief's copy; the hold keeps Retry). */
export const NETWORK_HOLD_TEXT =
  "Couldn't check that answer. Try sending again.";

/** The readying wait between Begin training and the first prompt (estimate: 3 seconds). */
export const READYING_SECONDS = 3;

export const readyingText = (seconds: number) =>
  `Training starts in ${seconds}`;

/** One tick of the readying countdown; null ends it. Reduce effects skips the wait at once. */
export function readyingTick(
  secondsLeft: number,
  reduceEffects: boolean,
): number | null {
  if (reduceEffects || secondsLeft <= 1) return null;
  return secondsLeft - 1;
}

const tierOf = (t: TierId | "timeout" | null): TierId | null =>
  t && t !== "timeout" ? t : null;

export interface HudData {
  /** The round on screen, 1 to 7. */
  round: number;
  /** The run score: the display-only points total (D-067b). */
  score: number;
  strip: (TierId | null)[];
}

/**
 * What the status bar shows: the round, the run score and the pixel charge (the brief's HUD).
 * While a scored answer is still animating, its square and its points stay hidden: they would
 * give the tier away before the pull-out ends. The intro (the hero) shows no HUD at all
 * (D-077 point 6), even though the snapshot already carries the empty strip.
 */
export function hudData(view: DirectorView): HudData | null {
  const s = view.snapshot;
  if (!("strip" in s) || s.phase === "intro") return null;
  const hidden =
    s.phase === "scored" && s.step === "animating" ? s.position - 1 : -1;
  const shown = s.strip.map((t, i) => (i === hidden ? null : t));
  const strip = shown.map(tierOf);
  const score =
    s.phase === "epoch_end"
      ? s.share.points
      : sumPoints(strip, (t) => TIERS[t].points);
  return { round: s.position, score, strip };
}

function Panel({ children }: { children: ReactNode }) {
  return <section className="hb-prompt hb-glass hb-panel">{children}</section>;
}

function cardData(
  view: DirectorView,
  s: Extract<SessionSnapshot, { phase: "scored" | "timeout" }>,
): ResultCardData {
  if (s.phase === "timeout") {
    return {
      kind: "lost",
      ...(s.reveal?.explanation ? { explanation: s.reveal.explanation } : {}),
      ...(s.reveal ? { rarity: s.reveal.rarity } : {}),
    };
  }
  const c = s.card;
  return {
    kind: "scored",
    tier: c.tier,
    display: c.display,
    ...(c.display === null && view.lastAnswer
      ? { answer: view.lastAnswer }
      : {}),
    ...(c.explanation ? { explanation: c.explanation } : {}),
    ...(c.source ? { source: c.source } : {}),
    rarity: c.rarity,
  };
}

/**
 * The finished day's rebuilt result card (B-12). The stored round carries the tier, the
 * display name and the points, but never the typed answer or the judge's reveal, so
 * those lines are absent here.
 */
function resultCardData(
  s: Extract<SessionSnapshot, { phase: "result" }>,
): ResultCardData {
  const c = s.card;
  if (c.kind === "lost") return { kind: "lost" };
  return {
    kind: "scored",
    tier: c.tier,
    display: c.display,
  };
}

function Center({ view, a }: { view: DirectorView; a: PlayActions }) {
  const s = view.snapshot;
  switch (s.phase) {
    case "loading":
      return (
        <Panel>
          <p className="hb-hint" role="status">
            {BOOT_TEXT}
          </p>
          <p className="hb-hint">{BOOT_FLAVOUR}</p>
        </Panel>
      );
    case "error":
      return (
        <Panel>
          <p role="alert">{s.message}</p>
          <button
            type="button"
            className="hb-cta hb-k-primary"
            onClick={a.start}
          >
            Retry
          </button>
        </Panel>
      );
    case "intro":
      // The title screen (P1-74) replaces the intro panel; it renders at the root, under
      // the floating layout, so the board can sit between the scene and the interface.
      return null;
    case "scored":
      // The result card is a bottom sheet in the dock (P1-56); the centre stays free.
      return null;
    case "timeout":
      return null;
    case "voided":
      // The judge was down the whole timer: nothing counted, nothing trained (D-048 Q4).
      return (
        <Panel>
          <div className="hb-kicker">Prompt voided</div>
          <p className="hb-hint">
            The judge was down the whole time, so this one does not count.
          </p>
          <button
            type="button"
            className="hb-cta hb-k-primary"
            onClick={a.replay}
          >
            Try this prompt again
          </button>
        </Panel>
      );
    case "epoch_end":
      // The recap moved to its own fitted layer over the dimmed scene (D-093 bug 1);
      // the centre stays free.
      return null;
    default:
      return null;
  }
}

/**
 * The run recap (D-093 bug 1): an opaque card on its own layer. The layer covers the
 * viewport and dims the scene behind it, so no drawn icon or the mascot can collide with
 * the card's text or peek below it, and the card fits the viewport with the actions in the
 * first screen (the css test computes the fit at 360x640, 412x915 and 1440x900). The copy
 * is the P1-79 recap's, unchanged. The top row carries the back arrow to the result
 * screen and the header logo (B-12); the exits row carries Home beside Hall of Fame.
 */
function RecapLayer({
  s,
  share,
  stored,
  onBackToResult,
  onHome,
  onHallOfFame,
}: {
  s: Extract<SessionSnapshot, { phase: "epoch_end" }>;
  share?: ShareDeps | undefined;
  stored?: PlayerStateV1 | null | undefined;
  /** The back arrow (B-12): the finished day's result screen. The browser back does the same. */
  onBackToResult?: () => void;
  /** The Home button (B-12): the title screen, the end of every chain out of the recap. */
  onHome?: () => void;
  /** The Hall of Fame exit (P1-112): goes home, then lands on the anchor. */
  onHallOfFame?: () => void;
}) {
  const base = import.meta.env.BASE_URL;
  const score = s.share.points;
  const line = recordLine(score, personalBest(stored));
  // The Home button (B-12) shares the Hall of Fame row, so the fitted card keeps every
  // action in one screen; the back arrow and the logo link sit in the top row.
  const home = onHome ? (
    <button type="button" className="hb-btn hb-k-secondary" onClick={onHome}>
      Home
    </button>
  ) : undefined;
  return (
    <div className="hb-recaplayer">
      <section className="hb-recap" aria-label="Run recap">
        <div className="hb-recaptop">
          {onBackToResult ? (
            <button
              type="button"
              className="hb-btn hb-k-icon"
              onClick={onBackToResult}
            >
              ← Back to result
            </button>
          ) : null}
          <a className="hb-brand" href={base} aria-label="Hebbel home">
            <span className="hb-brandmark" aria-hidden="true" />
            Hebbel
          </a>
        </div>
        <div className="hb-kicker">Training complete</div>
        <p className="hb-pq">
          {score} / {RUN_MAX}
        </p>
        <p className="hb-hint">Pixel charge · {chargePercent(score)}%</p>
        {line ? (
          <p className="hb-hint" role="status">
            {line}
          </p>
        ) : null}
        {share ? (
          <>
            <ChallengeCompare
              challenge={share.challenge}
              tiers={s.share.tiers}
              dayId={s.dayId}
            />
            <ShareSection
              deps={share}
              input={{
                dayId: s.dayId,
                points: score,
                tiers: s.share.tiers,
                strip: s.strip,
              }}
              answers={recapAnswers(stored?.today?.results)}
              onHallOfFame={onHallOfFame}
              exit={home}
            />
          </>
        ) : home ? (
          <div className="hb-shareactions">{home}</div>
        ) : null}
      </section>
    </div>
  );
}

type RoundSnapshot = PromptSnapshot | JudgingSnapshot | NoSignalSnapshot;

/** Keyed by prompt, so the draft starts empty on each one. */
function PromptDock({ s, a }: { s: RoundSnapshot; a: PlayActions }) {
  const [draft, setDraft] = useState("pendingText" in s ? s.pendingText : "");
  const fieldHost = useRef<HTMLDivElement>(null);
  const hold = "hold" in s ? s.hold : null;
  const inputError = "inputError" in s ? s.inputError : null;
  const busy = s.phase === "judging" || ("canType" in s && !s.canType);
  const retryable = hold?.kind === "network" || hold?.kind === "judge_resting";
  // The rate-limit wait and the judge's own message are more precise than the brief's
  // connection-failure line, so they keep their copy (P1-76).
  const holdText =
    hold?.kind === "rate_limited"
      ? `Too many tries. Wait ${Math.max(1, Math.ceil(hold.retryInMs / 1000))} seconds.`
      : hold?.kind === "network"
        ? NETWORK_HOLD_TEXT
        : (hold?.message ?? "");
  // The field keeps the draft while the judge is down; this puts the cursor back
  // in it, text selected, so a different answer is one keystroke away (P1-54).
  const focusAnswer = () => {
    const el = fieldHost.current?.querySelector<HTMLInputElement>(".hb-field");
    if (!el) return;
    el.focus();
    el.select();
  };
  // The suggestion line (contract change 6). The controller drops the suggestion on the
  // next send and on any phase change; "Keep editing" drops it through the actions when
  // they carry dismissSuggestion, and otherwise hides this suggestion in the view.
  const suggestion = s.phase === "no_signal" ? s.suggestion : undefined;
  const [keptEditing, setKeptEditing] = useState(false);
  useEffect(() => {
    if (suggestion === undefined) setKeptEditing(false);
  }, [suggestion]);
  const focusField = () => {
    fieldHost.current?.querySelector<HTMLInputElement>(".hb-field")?.focus();
  };
  return (
    <>
      <PromptCard position={s.position} text={s.prompt.text} />
      <div ref={fieldHost}>
        <InputBar
          value={draft}
          onChange={setDraft}
          onSubmit={() => a.submit(draft)}
          secondsLeft={s.remainingMs / 1000}
          totalSeconds={s.durationMs / 1000}
          noSignal={s.phase === "no_signal"}
          noSignalMessage={
            s.phase === "no_signal" ? noSignalMessage(s.reason) : undefined
          }
          shakeKey={s.phase === "no_signal" ? 3 - s.attemptsLeft : 0}
          busy={busy}
          checking={s.phase === "judging"}
          suggestion={
            suggestion !== undefined && !keptEditing ? suggestion : undefined
          }
          onSendSuggestion={(text) => sendSuggestion(a.submit, setDraft, text)}
          onKeepEditing={() =>
            keepEditing(
              a.dismissSuggestion,
              () => setKeptEditing(true),
              focusField,
            )
          }
        />
      </div>
      {holdText || inputError ? (
        <p className="hb-note hb-glass hb-panelnote" role="status">
          {holdText || (inputError ? INPUT_ERRORS[inputError] : "")}
        </p>
      ) : null}
      {hold?.kind === "judge_resting" ? (
        <div className="hb-judgeactions">
          <button
            type="button"
            className="hb-btn hb-k-secondary"
            onClick={focusAnswer}
          >
            Try a different answer
          </button>
          <button
            type="button"
            className="hb-btn hb-k-secondary"
            onClick={a.retry}
          >
            Retry
          </button>
        </div>
      ) : retryable ? (
        <button
          type="button"
          className="hb-btn hb-k-secondary"
          onClick={a.retry}
        >
          Retry
        </button>
      ) : null}
    </>
  );
}

export function PlayView({
  view,
  actions,
  share,
  sound,
  storage,
}: {
  view: DirectorView;
  actions: PlayActions;
  /** Share and challenge. Left out, the island plays without them. */
  share?: ShareDeps;
  /** The sound style wiring. Left out, the drawer shows no style choice. */
  sound?: SoundControls;
  /**
   * The player-state storage. Left out, the page's own localStorage is used, which is
   * the same storage the controller saves to in the browser.
   */
  storage?: StateStorage;
}) {
  const s = view.snapshot;
  const settings = "settings" in s ? s.settings : DEFAULT_SETTINGS;
  const hud = hudData(view);
  // The readying countdown between Begin training and the first prompt. The ref keeps the
  // tick reading the latest settings and action without restarting the timer on a re-render.
  const [readying, setReadying] = useState<number | null>(null);
  const latest = useRef({ reduce: view.reduceEffects, next: actions.next });
  latest.current = { reduce: view.reduceEffects, next: actions.next };
  useEffect(() => {
    if (readying === null) return;
    const id = setTimeout(() => {
      const step = readyingTick(readying, latest.current.reduce);
      setReadying(step);
      if (step === null) latest.current.next();
    }, 1000);
    return () => clearTimeout(id);
  }, [readying]);
  const begin = () => {
    // A finished day has no round to begin (D-118): its title offers come back
    // tomorrow, so neither the menu's Begin training nor a stray call starts one.
    if (s.phase === "intro" && s.finished) return;
    // Begin training owns a history entry, so the browser back returns into the game
    // instead of leaving the site (D-094). The marker guard keeps a resume or a reload
    // from stacking a second entry.
    if (s.phase === "intro") pushPlayEntry(window.history);
    // Reduce effects skips the wait at once; a resumed run goes straight back to its prompt.
    if (view.reduceEffects || s.phase !== "intro" || s.resumed) {
      actions.next();
      return;
    }
    setReadying(READYING_SECONDS);
  };
  // The board's .7s fade into the network: the title layer unmounts when the phase leaves
  // the intro, so a fade-only board layer lingers for the transition instead (P1-74).
  const [boardLeaving, setBoardLeaving] = useState(false);
  const prevPhase = useRef(s.phase);
  useEffect(() => {
    const wasIntro = prevPhase.current === "intro";
    prevPhase.current = s.phase;
    if (!wasIntro || s.phase === "intro") return;
    setBoardLeaving(true);
    const id = setTimeout(
      () => setBoardLeaving(false),
      view.reduceEffects ? 0 : 700,
    );
    return () => clearTimeout(id);
  }, [s.phase, view.reduceEffects]);
  const inRound =
    s.phase === "prompt" || s.phase === "judging" || s.phase === "no_signal";
  // A run is under way: the menu shows Resume and Back to title leaves it (P1-74).
  const runActive =
    inRound ||
    s.phase === "scored" ||
    s.phase === "timeout" ||
    s.phase === "voided";
  // The leave round confirmation (P1-77): asked only while a prompt is in flight, because
  // only then does leaving cost something (the clock keeps running). Between prompts the
  // title shows Resume, so Back to title goes there directly.
  const [leaveAsk, setLeaveAsk] = useState(false);
  const closeLeaveAsk = () => setLeaveAsk(false);
  // Keep playing pushes the game entry again: the popstate that opened this dialog already
  // consumed it, so the next back asks once more instead of leaving the site (D-094).
  const keepPlaying = () => {
    closeLeaveAsk();
    pushPlayEntry(window.history);
  };
  // Leave round closes and leaves with no push (P1-112): the old wiring ran the keep path
  // here, and the stray marked entry defeated the marker guard — the next Begin training
  // pushed nothing, and a second back could then leave the site from inside a live round.
  const leaveRound = () => {
    closeLeaveAsk();
    actions.start();
  };
  const backToTitle = () =>
    onLeaveRequest(inRound, () => setLeaveAsk(true), actions.start);
  // The finished day's screens, reached by choice (B-12): the result screen from the
  // home's View result, the recap from the result screen's View recap. Each push owns
  // its history entry, so the browser back steps recap to result to home.
  const viewResult = () => {
    pushScreenEntry(window.history, RESULT_HASH);
    actions.result();
  };
  const viewRecap = () => {
    pushScreenEntry(window.history, RECAP_HASH);
    actions.recap();
  };
  // The recap's and the result screen's Home (D-118): the session returns to the title
  // screen and the game entry is cleared from the URL. The browser back needs no call:
  // its popstate consumed the entry, and the handler walks the same chain home.
  const [landHall, setLandHall] = useState(false);
  const goHomeFromCard = () => {
    clearPlayEntry(window.history, window.location.pathname);
    actions.title();
  };
  const hallOfFameExit = () => {
    setLandHall(true);
    goHomeFromCard();
  };
  // The popstate wiring (D-094, D-118): the decision is popstateAction, run through
  // runPopAction from the latest phase and whether the menu dialog is open. The ref
  // keeps the listener reading the latest values without re-subscribing on every
  // phase change.
  const popRef = useRef({
    phase: s.phase,
    start: actions.start,
    home: actions.title,
    result: actions.result,
  });
  useEffect(() => {
    const onPop = () => {
      const { phase, start, home, result } = popRef.current;
      const menu = document.querySelector<HTMLDialogElement>(
        "dialog.hb-menudialog[open]",
      );
      runPopAction(popstateAction(phase, menu !== null), {
        closeDialog: () => {
          menu?.close();
          pushPlayEntry(window.history);
        },
        ask: () => setLeaveAsk(true),
        leave: start,
        // The pop consumed an entry, so the result screen pushes its own: the next
        // back then lands on the home entry and the chain ends there (B-12).
        showResult: () => {
          pushScreenEntry(window.history, RESULT_HASH);
          result();
        },
        goHome: home,
      });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // The settings surface until P1-77 lands is the existing controls drawer.
  const controlsHost = useRef<HTMLDivElement>(null);
  const openControls = () => {
    const d =
      controlsHost.current?.querySelector<HTMLDetailsElement>("details");
    if (d) d.open = true;
  };
  const notes = [...view.notes];
  if ("storageOk" in s && !s.storageOk) notes.push(STORAGE_NOTE);
  if (s.phase === "timeout" && s.revealFailed) {
    notes.push("Couldn't load the rarity this time. Your timeout is saved.");
  }
  const hasControls = s.phase !== "loading" && s.phase !== "error";
  // The shell wiring (D-077): while a run is in progress the body carries the playing class,
  // so the hero and the panels hide and the page does not scroll; on the way home the class
  // drops and the scroll resets to the top. The recap ends it by going home (D-118).
  const playing = isPlayingPhase(s.phase);
  useEffect(() => {
    applyPlaying(playing);
    return () => document.body.classList.remove(PLAYING_CLASS);
  }, [playing]);
  // The Hall of Fame landing (P1-112): the class drop above has returned the page and
  // unlocked the scroll; the same pass then lands the page on the section, over the
  // scroll-to-top of the drop. Declared after it, so it runs second.
  useEffect(() => {
    if (!landHall || s.phase !== "intro") return;
    setLandHall(false);
    landOnHallOfFame(document);
  }, [landHall, s.phase]);
  // The popstate ref reads the latest render's phase and actions.
  popRef.current = {
    phase: s.phase,
    start: actions.start,
    home: actions.title,
    result: actions.result,
  };
  // The menu dialog: on the hero it sits in the siteBar (D-077 point 2); during a run it
  // docks to the game screen. The same element, mounted in one place at a time.
  const menu = (
    <GameMenu
      runActive={runActive}
      roundLive={inRound}
      onBegin={begin}
      onBackToTitle={backToTitle}
      onOpenSettings={openControls}
    />
  );
  // The recap reads the stored state once per snapshot: the personal best over history
  // and the round's answers for the private list. A missing or corrupt state reads as
  // a new player (readState never throws).
  const stored =
    s.phase === "epoch_end" ? readState(storage ?? browserStorage()) : null;
  // The result card lives in the dock, so it is counted into --hb-inset-bottom and the network
  // refits above it (P1-56). It shows once the animation is done, or straight away on a timeout.
  const card =
    (s.phase === "scored" && s.step === "card" && !view.replaying) ||
    s.phase === "timeout"
      ? cardData(view, s)
      : null;
  // The final card is the run's result screen (B-12): View recap continues to the
  // recap, and the row under the card carries the header logo and Home.
  const base = import.meta.env.BASE_URL;
  const homeRow = (
    <div className="hb-shareactions">
      <a className="hb-brand" href={base} aria-label="Hebbel home">
        <span className="hb-brandmark" aria-hidden="true" />
        Hebbel
      </a>
      <button
        type="button"
        className="hb-btn hb-k-secondary"
        onClick={goHomeFromCard}
      >
        Home
      </button>
    </div>
  );
  return (
    <HebbelRoot reduceEffects={view.reduceEffects}>
      {s.phase === "intro" ? (
        <TitleScreen
          resumed={s.resumed}
          notice={NOTICE_TEXT[s.notice]}
          challenge={
            share ? (
              <ChallengeIntro
                challenge={share.challenge}
                dayId={s.dayId}
                linkBase={share.linkBase}
              />
            ) : null
          }
          starting={readying !== null}
          menu={menu}
          onBegin={begin}
          {...(s.finished
            ? {
                finished: {
                  points: s.finished.points,
                  onViewResult: viewResult,
                },
              }
            : {})}
        />
      ) : boardLeaving ? (
        <TitleBoardFade />
      ) : null}
      <FloatingLayout
        top={hud ? <Hud {...hud} /> : null}
        center={
          readying === null ? (
            <Center view={view} a={actions} />
          ) : (
            <Panel>
              <p className="hb-hint" role="status">
                {readyingText(readying)}
              </p>
            </Panel>
          )
        }
        bottom={
          <>
            {card ? (
              <>
                <ResultCard
                  sheet
                  result={card}
                  mascotStage={view.stage}
                  onContinue={actions.next}
                  continueLabel={
                    "position" in s && s.position >= 7
                      ? "View recap"
                      : undefined
                  }
                />
                <ResultAnnouncer result={card} />
                {"position" in s && s.position >= 7 ? homeRow : null}
              </>
            ) : null}
            {s.phase === "result" ? (
              <>
                <ResultCard
                  sheet
                  result={resultCardData(s)}
                  mascotStage={view.stage}
                  onContinue={viewRecap}
                  continueLabel="View recap"
                />
                {homeRow}
              </>
            ) : null}
            {inRound ? (
              <PromptDock key={`${s.dayId}:${s.position}`} s={s} a={actions} />
            ) : null}
            {view.arrivalCaption ? (
              <p className="hb-note hb-glass hb-panelnote" role="status">
                {FIRST_RUN_CAPTION}
              </p>
            ) : null}
            {notes.map((n) => (
              <p
                key={n}
                className="hb-note hb-glass hb-panelnote"
                role="status"
              >
                {n}
              </p>
            ))}
            {hasControls ? (
              <div className="hb-menurow">
                {s.phase !== "intro" ? menu : null}
                <div className="hb-drawerhost" ref={controlsHost}>
                  <Controls
                    onReplay={actions.replay}
                    onSkip={actions.skip}
                    canSkip={s.phase === "scored" && s.step === "animating"}
                    fast={settings.fastMode}
                    onFastChange={(on) => actions.settings({ fastMode: on })}
                    reduceEffects={settings.reduceEffects}
                    onReduceEffectsChange={(on) =>
                      actions.settings({ reduceEffects: on })
                    }
                    waitForContinue={settings.waitForContinue}
                    onWaitForContinueChange={(on) =>
                      actions.settings({ waitForContinue: on })
                    }
                    {...(sound
                      ? {
                          sound: settings.sound,
                          onSoundChange: (on: boolean) =>
                            actions.settings({ sound: on }),
                          soundStyle: sound.style,
                          onSoundStyleChange: sound.onStyleChange,
                        }
                      : {})}
                  />
                </div>
              </div>
            ) : null}
          </>
        }
      />
      {s.phase === "epoch_end" ? (
        <RecapLayer
          s={s}
          share={share}
          stored={stored}
          onBackToResult={actions.result}
          onHome={goHomeFromCard}
          onHallOfFame={hallOfFameExit}
        />
      ) : null}
      <LeaveConfirmDialog
        open={leaveAsk}
        onKeep={keepPlaying}
        onLeave={leaveRound}
      />
    </HebbelRoot>
  );
}
