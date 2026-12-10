import {
  type EpochSummary,
  MAX_ANSWER_LENGTH,
  type NetworkVisualState,
  type PlayerStateV1,
  PlayerStateV1Schema,
  type PublicDay,
  type ScoredAnswer,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import {
  applyBatch,
  beginDay,
  type Clock,
  DEFAULT_MAX_ATTEMPTS,
  dayIdAt,
  effectiveStreak,
  initialMachine,
  type LoadNotice,
  loadState,
  type MachineOptions,
  type MachineState,
  networkFor,
  type OutageReply,
  outageVoid,
  PromptTimer,
  planBatch,
  RULES_VERSION,
  readCache,
  rebuildNetwork,
  recordAnswer,
  resolveActiveDay,
  type StateStorage,
  saveState,
  stageFor,
  toVisualState,
  transition,
} from "@hebbel/game-core";
import { type ApiClient, isApiError, makeSessionId } from "../api";
import {
  type CardData,
  EMPTY_DAY_MESSAGE,
  type EpochEndSnapshot,
  type Hold,
  type InputError,
  JUDGE_RESTING_MESSAGE,
  NO_SIGNAL_MESSAGE,
  type NoSignalReason,
  type PromptView,
  type ResultSnapshot,
  type ScoredSnapshot,
  type SessionController,
  type SessionSnapshot,
  type Settings,
  type StripItem,
  type TimeoutSnapshot,
} from "./types";

export interface SessionOptions {
  /** Makes the API client once the session id is known. */
  api: (sessionId: string) => ApiClient;
  storage: StateStorage;
  /** Milliseconds, like `Date.now`. Injected so tests can use a fake. */
  clock: Clock;
  newSessionId?: () => string;
  /** Calls `fn` every `ms` until the returned function is called. Defaults to setInterval. */
  ticker?: (fn: () => void, ms: number) => () => void;
  tickMs?: number;
  /** Wait used when a rate-limit reply carries no Retry-After. */
  defaultWaitSec?: number;
}

const MACHINE: MachineOptions = {
  maxAttempts: DEFAULT_MAX_ATTEMPTS,
  dev: false,
};

const defaultTicker = (fn: () => void, ms: number) => {
  const id = setInterval(fn, ms);
  return () => clearInterval(id);
};

type InternalHold =
  | { kind: "network"; message: string }
  | { kind: "rate_limited"; message: string; until: number }
  | { kind: "judge_resting"; message: string };

type Ui =
  | { k: "loading" }
  | { k: "error"; message: string }
  | { k: "empty" }
  | { k: "intro"; notice: LoadNotice; resumed: boolean; finished: boolean }
  | { k: "round" }
  | {
      k: "scored";
      step: "animating" | "card";
      skipped: boolean;
      before: NetworkVisualState;
      plan: ScoredSnapshot["plan"];
      after: NetworkVisualState;
      card: CardData;
    }
  | {
      k: "timeout";
      network: NetworkVisualState;
      reveal: TimeoutSnapshot["reveal"];
      failed: boolean;
    }
  | { k: "voided" }
  | {
      k: "result";
      card: ResultSnapshot["card"];
      summary: EpochSummary;
      share: EpochEndSnapshot["share"];
    }
  | { k: "epoch_end"; summary: EpochSummary; share: EpochEndSnapshot["share"] };

function cardFrom(scored: ScoredAnswer, locked: boolean): CardData {
  return {
    tier: scored.tier,
    display: scored.display,
    points: scored.points,
    ...(scored.explanation === undefined
      ? {}
      : { explanation: scored.explanation }),
    ...(scored.source === undefined ? {} : { source: scored.source }),
    rarity: scored.rarity,
    locked,
  };
}

export function createSessionController(
  options: SessionOptions,
): SessionController {
  const { storage, clock } = options;
  const newSessionId = options.newSessionId ?? makeSessionId;
  const ticker = options.ticker ?? defaultTicker;
  const tickMs = options.tickMs ?? 250;
  const defaultWaitSec = options.defaultWaitSec ?? 5;

  let state: PlayerStateV1 | null = null;
  let client: ApiClient | null = null;
  let day: PublicDay | null = null;
  let machine: MachineState = initialMachine(1);
  let timer: PromptTimer | null = null;
  let ui: Ui = { k: "loading" };
  let pendingText = "";
  let inputError: InputError | null = null;
  let hold: InternalHold | null = null;
  /** The counted reason of the live no-signal reply; it picks the rendered line (D-082 point 3). */
  let noSignalReason: NoSignalReason | undefined;
  /**
   * The suggested spelling of the live no-signal reply (contract change 6), or undefined.
   * Dropped on every new send, on dismissSuggestion and on any phase change, so a stale
   * suggestion never renders.
   */
  let noSignalSuggestion: string | undefined;
  /**
   * The replies the prompt on screen has produced, in order (P1-54). `outageVoid`
   * reads it when the timer runs out: only a prompt whose last reply was a judge
   * outage is voided; anything counted after the outage makes it a normal timeout.
   */
  let promptReplies: OutageReply[] = [];
  let storageOk = true;
  let savesAllowed = true;
  let lossStart = 1;
  let stageBefore: 0 | 1 | 2 | 3 | 4 = 0;
  /**
   * The record of the finished day the session is on, or null. Set whenever a day is
   * entered or the view goes home; showRecap renders it by choice from the title
   * screen (D-118).
   */
  let finishedRec: PlayerStateV1["history"][number] | null = null;
  /** Bumps on start and dispose, so a late reply from an old run is dropped. */
  let gen = 0;
  /** Bumps on every send, so a late reply cannot overwrite a newer send. */
  let sendSeq = 0;
  let disposed = false;
  let stopTicker: (() => void) | null = null;
  let snapshot: SessionSnapshot = { phase: "loading" };
  const listeners = new Set<() => void>();

  // ---- snapshot ----

  function stripOf(): StripItem[] {
    const rec = day ? state?.history.find((h) => h.dayId === day?.dayId) : null;
    if (rec) {
      return rec.tiers.map((t, i) => (rec.timedOut[i] ? "timeout" : t));
    }
    const results = state?.today?.results ?? [];
    return Array.from({ length: 7 }, (_, i) => {
      const r = results[i];
      if (!r) return null;
      return "timedOut" in r ? "timeout" : r.tier;
    });
  }

  function common() {
    if (!state || !day) throw new Error("session not started");
    const position =
      ui.k === "intro"
        ? (state.today?.currentPosition ?? 1)
        : Math.min(7, machine.position);
    return {
      dayId: day.dayId,
      dayNumber: day.number,
      position,
      strip: stripOf(),
      settings: { ...state.settings },
      storageOk,
    };
  }

  function holdView(): Hold | null {
    if (!hold) return null;
    if (hold.kind === "rate_limited") {
      return {
        kind: "rate_limited",
        message: hold.message,
        retryInMs: Math.max(0, hold.until - clock()),
      };
    }
    return { kind: hold.kind, message: hold.message };
  }

  function promptView(c: { position: number }): PromptView {
    const prompt = day?.prompts[c.position - 1];
    if (!prompt || !timer) throw new Error("no prompt on screen");
    return {
      prompt: { ...prompt },
      durationMs: timer.durationMs,
      remainingMs: timer.remainingMs(),
      attemptsLeft: machine.attemptsLeft,
    };
  }

  function canType(): boolean {
    // The field stays editable in every hold (P1-54); only the phase and the
    // attempt count decide. Sending is what a hold can refuse.
    return (
      machine.attemptsLeft > 0 &&
      (machine.state === "prompt" || machine.state === "no-signal")
    );
  }

  function build(): SessionSnapshot {
    switch (ui.k) {
      case "loading":
        return { phase: "loading" };
      case "error":
        return { phase: "error", message: ui.message, canRetry: true };
      case "empty":
        // No day is published for today (P2-48): the calm empty state, no retry.
        return { phase: "empty", message: EMPTY_DAY_MESSAGE };
      case "intro": {
        if (!state) throw new Error("session not started");
        return {
          phase: "intro",
          ...common(),
          notice: ui.notice,
          resumed: ui.resumed,
          ...(ui.finished && finishedRec
            ? { finished: { points: finishedRec.points } }
            : {}),
          streak: effectiveStreak(state, day?.dayId ?? ""),
          network: toVisualState(networkFor(state)),
        };
      }
      case "round": {
        const c = common();
        const view = promptView(c);
        if (machine.state === "submitting") {
          return { phase: "judging", ...c, ...view };
        }
        if (machine.state === "no-signal") {
          return {
            phase: "no_signal",
            ...c,
            ...view,
            reason: noSignalReason,
            message: NO_SIGNAL_MESSAGE,
            ...(noSignalSuggestion === undefined
              ? {}
              : { suggestion: noSignalSuggestion }),
            canType: canType(),
            inputError,
            hold: holdView(),
            pendingText,
          };
        }
        return {
          phase: "prompt",
          ...c,
          ...view,
          pendingText,
          inputError,
          hold: holdView(),
          canType: canType(),
        };
      }
      case "scored":
        return {
          phase: "scored",
          ...common(),
          step: ui.step,
          before: ui.before,
          plan: ui.plan,
          after: ui.step === "card" ? ui.after : null,
          card: ui.card,
          skipped: ui.skipped,
          autoContinue: !state?.settings.waitForContinue,
        };
      case "timeout":
        return {
          phase: "timeout",
          ...common(),
          network: ui.network,
          reveal: ui.reveal,
          revealFailed: ui.failed,
          autoContinue: !state?.settings.waitForContinue,
        };
      case "voided":
        return { phase: "voided", ...common() };
      case "result":
        if (!state) throw new Error("session not started");
        return {
          phase: "result",
          ...common(),
          card: ui.card,
          summary: ui.summary,
          share: ui.share,
          network: toVisualState(networkFor(state)),
        };
      case "epoch_end": {
        if (!state) throw new Error("session not started");
        return {
          phase: "epoch_end",
          ...common(),
          summary: ui.summary,
          share: ui.share,
          network: toVisualState(networkFor(state)),
        };
      }
    }
  }

  function syncTicker(): void {
    const wanted =
      !disposed &&
      ui.k === "round" &&
      (machine.state === "prompt" || machine.state === "no-signal");
    if (wanted && !stopTicker) stopTicker = ticker(tick, tickMs);
    else if (!wanted && stopTicker) {
      stopTicker();
      stopTicker = null;
    }
  }

  function emit(): void {
    if (disposed) return;
    snapshot = build();
    syncTicker();
    for (const l of [...listeners]) l();
  }

  function save(): void {
    if (!state) return;
    if (!savesAllowed) {
      storageOk = false;
      return;
    }
    storageOk = saveState(storage, state);
  }

  // ---- start ----

  async function start(): Promise<void> {
    const run = ++gen;
    finishedRec = null;
    stopRound();
    ui = { k: "loading" };
    emit();
    try {
      const loaded = loadState(storage, {
        nowMs: clock(),
        newSessionId,
      });
      state = loaded.state;
      savesAllowed = loaded.notice !== "corrupt-unsaved";
      storageOk = savesAllowed;
      client = options.api(state.sessionId);
      const now = clock();
      const active = resolveActiveDay(state, now);
      const fetched =
        active === dayIdAt(now)
          ? await client.getToday()
          : await client.getDay(active);
      if (run !== gen || disposed) return;
      day = fetched;
      enterDay(loaded.notice);
    } catch (e) {
      if (run !== gen || disposed) return;
      if (isApiError(e) && e.kind === "not_found") {
        // The day endpoint answered 404: no day is published for today (P2-48).
        // A retry cannot work, so this is the calm empty state, not an error.
        ui = { k: "empty" };
        emit();
        return;
      }
      ui = {
        k: "error",
        message: isApiError(e) ? e.message : "Something went wrong. Try again.",
      };
      emit();
    }
  }

  function enterDay(notice: LoadNotice): void {
    if (!state || !day) return;
    const played = state.history.find((h) => h.dayId === day?.dayId) ?? null;
    state = beginDay(state, day.dayId);
    finishedRec = played;
    if (played) {
      // B-11: home is always the entry point (D-118). A finished day opens on the
      // title screen with its "come back tomorrow" state; the recap opens by choice
      // (showRecap), never on its own.
      prepareFinished(played);
      ui = { k: "intro", notice, resumed: false, finished: true };
      emit();
      return;
    }
    const today = state.today;
    if (!today || today.dayId !== day.dayId) {
      ui = { k: "error", message: "That day isn't open yet." };
      emit();
      return;
    }
    const finished = readCache(state) ?? rebuildNetwork(state);
    lossStart = finished.loss;
    stageBefore = state.totals.stage;
    machine = initialMachine(today.currentPosition);
    save();
    ui = {
      k: "intro",
      notice,
      resumed: today.currentPosition > 1,
      finished: false,
    };
    emit();
  }

  /**
   * Sets the epoch-end inputs for a finished day, so showRecap can render its recap
   * without a replay and without a network call.
   */
  function prepareFinished(rec: PlayerStateV1["history"][number]): void {
    if (!state) return;
    const before = {
      ...state,
      history: state.history.filter((h) => h.dayId !== rec.dayId),
      totals: { ...state.totals, epochs: state.totals.epochs - 1 },
    };
    // The cache is for the finished day, so replay the history without it.
    lossStart = rebuildNetwork(before).loss;
    stageBefore = stageFor(state.totals.pointsAllTime - rec.points);
    machine = initialMachine(8);
  }

  function epochEnd(rec: PlayerStateV1["history"][number]): Ui {
    if (!state || !day) throw new Error("session not started");
    const lossEnd = networkFor(state).loss;
    return {
      k: "epoch_end",
      summary: {
        epoch: state.totals.epochs,
        lossStart,
        lossEnd,
        points: rec.points,
        stageBefore,
        stageAfter: state.totals.stage,
      },
      share: {
        number: day.number,
        tiers: [...rec.tiers],
        timedOut: [...rec.timedOut],
        points: rec.points,
        streak: state.streak.current,
        stage: state.totals.stage,
      },
    };
  }

  function stopRound(): void {
    if (stopTicker) {
      stopTicker();
      stopTicker = null;
    }
    hold = null;
    pendingText = "";
    inputError = null;
    noSignalSuggestion = undefined;
  }

  // ---- round ----

  function beginPrompt(): void {
    // A finished day has no round to begin (D-118): its title offers come back
    // tomorrow, so a stray begin command is a no-op.
    if (!day || finishedRec) return;
    pendingText = "";
    inputError = null;
    hold = null;
    noSignalSuggestion = undefined;
    promptReplies = [];
    machine = transition(machine, { type: "START" }, MACHINE);
    timer = new PromptTimer(clock, day.timerSeconds * 1000);
    timer.start();
    ui = { k: "round" };
    emit();
  }

  function leaveHoldIfOver(): void {
    if (hold?.kind === "rate_limited" && clock() >= hold.until) {
      hold = null;
      timer?.resume();
    }
  }

  async function submit(text: string): Promise<void> {
    if (ui.k !== "round" || !timer) return;
    if (machine.state !== "prompt" && machine.state !== "no-signal") return;
    leaveHoldIfOver();
    // A rate limit still refuses to send; a network error and the judge resting
    // do not: a fresh send keeps the attempt number (P1-54).
    if (hold?.kind === "rate_limited") return;
    if (timer.expired()) {
      timerEnded();
      return;
    }
    if (machine.attemptsLeft <= 0) return;
    const trimmed = text.trim();
    if (trimmed.length < 1) {
      inputError = "empty";
      emit();
      return;
    }
    if (trimmed.length > MAX_ANSWER_LENGTH) {
      inputError = "too_long";
      emit();
      return;
    }
    await send(trimmed);
  }

  async function retry(): Promise<void> {
    if (ui.k !== "round" || !hold) return;
    if (hold.kind === "rate_limited") return;
    if (!pendingText) return;
    const text = pendingText;
    if (hold.kind === "judge_resting") hold = null;
    await submit(text);
  }

  async function send(text: string): Promise<void> {
    if (!state || !day || !client || !timer) return;
    const run = gen;
    // Bumps on every send, so a late reply from an abandoned send is dropped
    // even if a newer send has started (P1-54).
    const seq = ++sendSeq;
    const orig = machine;
    pendingText = text;
    inputError = null;
    hold = null;
    // A new send drops the previous reply's suggestion (contract change 6).
    noSignalSuggestion = undefined;
    let next = machine;
    if (next.state === "no-signal") {
      next = transition(next, { type: "RETRY" }, MACHINE);
    }
    const attempt = (MACHINE.maxAttempts - next.attemptsLeft + 1) as 1 | 2 | 3;
    machine = transition(next, { type: "SUBMIT" }, MACHINE);
    timer.pause();
    emit();
    const prompt = day.prompts[machine.position - 1];
    if (!prompt) return;
    let res: Awaited<ReturnType<ApiClient["answer"]>>;
    try {
      res = await client.answer({
        dayId: day.dayId,
        promptId: prompt.id,
        answer: text,
        attempt,
      });
    } catch (e) {
      if (run !== gen || disposed || seq !== sendSeq) return;
      machine = orig;
      if (isApiError(e) && e.kind === "rate_limited") {
        const sec = e.retryAfterSec ?? defaultWaitSec;
        hold = {
          kind: "rate_limited",
          message: `Too many tries. Wait ${Math.ceil(sec)} seconds.`,
          until: clock() + sec * 1000,
        };
      } else {
        hold = {
          kind: "network",
          message: isApiError(e)
            ? e.message
            : "Something went wrong. Try again.",
        };
        timer.resume();
      }
      emit();
      return;
    }
    if (run !== gen || disposed || seq !== sendSeq) return;
    if (res.kind === "no_signal") {
      promptReplies.push({ kind: "no_signal", reason: res.reason });
      if (
        res.reason === "judge_unavailable" ||
        res.reason === "budget_exhausted"
      ) {
        // Not the player's miss: no attempt used. The timer resumes at once and
        // keeps counting down; the field stays editable (P1-54).
        machine = orig;
        hold = { kind: "judge_resting", message: JUDGE_RESTING_MESSAGE };
        timer.resume();
        emit();
        return;
      }
      // Past the judge's own troubles the reason is counted: it picks the rendered
      // line, the brief's miss line or the locked judge one (D-082 point 3).
      noSignalReason = res.reason;
      // The reply's suggested spelling, when the server named one (contract change 6).
      noSignalSuggestion = res.suggestion;
      machine = transition(
        machine,
        { type: "NO_SIGNAL", attemptsLeft: res.attemptsLeft },
        MACHINE,
      );
      timer.resume();
      emit();
      return;
    }
    promptReplies.push(
      res.kind === "locked" ? { kind: "locked" } : { kind: "scored" },
    );
    scored(
      res.kind === "locked" ? res.previous : res,
      res.kind === "locked",
      text,
    );
  }

  /**
   * Records a scored answer. When the judge names no display form (null on the fixture
   * judge and on a dead end, B-13), the player's own typed text is stored in its place:
   * the recap's private answers list then has a line to show, on this device only.
   */
  function scored(answer: ScoredAnswer, locked: boolean, text: string): void {
    if (!state || !day) return;
    const position = machine.position;
    const tier: TierId = answer.tier;
    const netBefore = networkFor(state);
    const plan = planBatch(day.dayId, position, tier, netBefore, RULES_VERSION);
    const netAfter = applyBatch(netBefore, plan);
    machine = transition(
      machine,
      { type: locked ? "LOCKED" : "SCORED" },
      MACHINE,
    );
    state = recordAnswer(state, position, {
      tier,
      display: answer.display || text,
      points: answer.points,
    });
    save();
    pendingText = "";
    noSignalSuggestion = undefined;
    ui = {
      k: "scored",
      step: "animating",
      skipped: false,
      before: toVisualState(netBefore),
      plan,
      after: toVisualState(netAfter),
      card: cardFrom(answer, locked),
    };
    emit();
  }

  function animationDone(skipped = false): void {
    if (ui.k !== "scored" || ui.step !== "animating") return;
    machine = transition(machine, { type: "ANIMATION_DONE" }, MACHINE);
    ui = { ...ui, step: "card", skipped };
    emit();
  }

  async function timeoutNow(): Promise<void> {
    if (!state || !day || !client || !timer) return;
    if (machine.state !== "prompt" && machine.state !== "no-signal") return;
    const run = gen;
    const position = machine.position;
    const prompt = day.prompts[position - 1];
    if (!prompt) return;
    machine = transition(machine, { type: "TIMEOUT" }, MACHINE);
    timer.pause();
    // Record first, so a reload cannot hand the prompt back.
    state = recordAnswer(state, position, { timedOut: true });
    save();
    machine = transition(machine, { type: "ANIMATION_DONE" }, MACHINE);
    pendingText = "";
    inputError = null;
    hold = null;
    noSignalSuggestion = undefined;
    const shown: Ui = {
      k: "timeout",
      network: toVisualState(networkFor(state)),
      reveal: null,
      failed: false,
    };
    ui = shown;
    emit();
    let reveal: TimeoutSnapshot["reveal"] = null;
    try {
      const r = await client.timeout({ dayId: day.dayId, promptId: prompt.id });
      reveal = {
        rarity: r.rarity,
        ...(r.explanation === undefined ? {} : { explanation: r.explanation }),
      };
    } catch {
      // Quiet: the timeout is already recorded here.
    }
    if (run !== gen || disposed || ui !== shown) return;
    ui = { ...shown, reveal, failed: reveal === null };
    emit();
  }

  /**
   * The timer reached zero (P1-54). A prompt whose last reply was a judge outage is
   * voided: nothing recorded, nothing trained, no timeout call. Any other prompt
   * times out as before.
   */
  function timerEnded(): void {
    if (outageVoid(promptReplies)) voidNow();
    else void timeoutNow();
  }

  /**
   * Voids the prompt on screen (D-048 Q4). Nothing is stored: no result, no save,
   * no timeout call, so the Worker keeps the prompt unlocked and a reload hands
   * the same prompt back with a fresh timer.
   */
  function voidNow(): void {
    if (!timer) return;
    if (machine.state !== "prompt" && machine.state !== "no-signal") return;
    machine = transition(machine, { type: "VOID" }, MACHINE);
    timer.pause();
    pendingText = "";
    inputError = null;
    hold = null;
    noSignalSuggestion = undefined;
    ui = { k: "voided" };
    emit();
  }

  /** From the voided panel: the same prompt, a fresh timer and full attempts. */
  function replay(): void {
    if (ui.k !== "voided" || !day) return;
    machine = transition(machine, { type: "REPLAY" }, MACHINE);
    promptReplies = [];
    pendingText = "";
    inputError = null;
    hold = null;
    noSignalSuggestion = undefined;
    timer = new PromptTimer(clock, day.timerSeconds * 1000);
    timer.start();
    ui = { k: "round" };
    emit();
  }

  function tick(): void {
    if (ui.k !== "round" || !timer) return;
    leaveHoldIfOver();
    if (
      (machine.state === "prompt" || machine.state === "no-signal") &&
      timer.running &&
      timer.expired()
    ) {
      timerEnded();
      return;
    }
    emit();
  }

  function advance(): void {
    if (ui.k === "intro") {
      beginPrompt();
      return;
    }
    const onCard =
      (ui.k === "scored" && ui.step === "card") || ui.k === "timeout";
    if (!onCard || !state) return;
    machine = transition(machine, { type: "CONTINUE" }, MACHINE);
    if (machine.state === "prompt") {
      timer = new PromptTimer(clock, (day?.timerSeconds ?? 25) * 1000);
      timer.start();
      pendingText = "";
      inputError = null;
      hold = null;
      noSignalSuggestion = undefined;
      ui = { k: "round" };
      emit();
      return;
    }
    const rec = state.history.find((h) => h.dayId === day?.dayId);
    if (!rec) return;
    // The last verdict leads to the result screen (score and strip); View recap goes on.
    ui = resultUi(rec);
    emit();
  }

  /**
   * The brief's "Keep editing" (contract change 6): the suggestion line goes and the
   * field keeps the player's text. A new reply may name a suggestion again.
   */
  function dismissSuggestion(): void {
    if (noSignalSuggestion === undefined) return;
    noSignalSuggestion = undefined;
    emit();
  }

  /**
   * Home is always the Back to title target (D-118): the title screen, with the
   * finished day's "come back tomorrow" state when the day is done, Resume when a
   * round is still under way. It works from the session in memory, so no network
   * call and no re-entry of the day.
   */
  function toTitle(): void {
    if (!state || !day) return;
    stopRound();
    const played = state.history.find((h) => h.dayId === day?.dayId) ?? null;
    finishedRec = played;
    if (played) {
      prepareFinished(played);
      ui = { k: "intro", notice: "none", resumed: false, finished: true };
    } else {
      const finished = readCache(state) ?? rebuildNetwork(state);
      lossStart = finished.loss;
      stageBefore = state.totals.stage;
      const today = state.today;
      const position =
        today && today.dayId === day.dayId ? today.currentPosition : 1;
      machine = initialMachine(position);
      ui = {
        k: "intro",
        notice: "none",
        resumed: position > 1,
        finished: false,
      };
    }
    emit();
  }

  /**
   * The record of the day the session is on when it is finished, from the stash or
   * the history. The stash is empty on a day that finished live in this session, so
   * the history is the fallback.
   */
  function finishedRecord(): PlayerStateV1["history"][number] | null {
    if (!state || !day) return null;
    return (
      finishedRec ?? state.history.find((h) => h.dayId === day?.dayId) ?? null
    );
  }

  /**
   * The finished day's last result, on its own (B-12): the screen between the recap
   * and home. The card is rebuilt from the stored round, so it works the same after a
   * reload and straight after the live end; no network call and no reveal extras.
   */
  function showResult(): void {
    if (!state || !day) return;
    const rec = finishedRecord();
    if (!rec) return;
    ui = resultUi(rec);
    emit();
  }

  /**
   * The result screen's state: the last round's card and the run's score. The card comes
   * from the stored round, falling back to the history record when the round is gone.
   */
  function resultUi(rec: PlayerStateV1["history"][number]): Ui {
    if (!state) throw new Error("session not started");
    const today = state.today;
    const results = today && today.dayId === day?.dayId ? today.results : null;
    const last = results?.[results.length - 1] ?? null;
    let card: ResultSnapshot["card"];
    if (last) {
      card =
        "timedOut" in last
          ? { kind: "lost" }
          : {
              kind: "scored",
              tier: last.tier,
              display: last.display ?? null,
              points: last.points,
            };
    } else if (rec.timedOut[rec.timedOut.length - 1]) {
      card = { kind: "lost" };
    } else {
      const tier = rec.tiers[rec.tiers.length - 1] ?? "hall";
      card = {
        kind: "scored",
        tier,
        display: null,
        points: TIERS[tier].points,
      };
    }
    const end = epochEnd(rec);
    if (end.k !== "epoch_end") throw new Error("epoch end expected");
    return { k: "result", card, summary: end.summary, share: end.share };
  }

  /** Opens the finished day's recap by choice, from the home or result screen (D-118). */
  function showRecap(): void {
    if (ui.k !== "intro" && ui.k !== "result") return;
    const rec = finishedRecord();
    if (!rec) return;
    ui = epochEnd(rec);
    emit();
  }

  function setSettings(patch: Partial<Settings>): void {
    if (!state) return;
    // Drop undefined keys, then check the whole object with the contract schema.
    const defined = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined),
    );
    const merged = PlayerStateV1Schema.shape.settings.safeParse({
      ...state.settings,
      ...defined,
    });
    if (!merged.success) return;
    state = { ...state, settings: merged.data };
    save();
    emit();
  }

  function dispose(): void {
    disposed = true;
    gen++;
    if (stopTicker) {
      stopTicker();
      stopTicker = null;
    }
    listeners.clear();
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    start,
    toTitle,
    showResult,
    showRecap,
    submit,
    retry,
    dismissSuggestion,
    replay,
    continue: advance,
    animationDone: () => animationDone(false),
    skipAnimation: () => animationDone(true),
    setSettings,
    tick,
    dispose,
  };
}
