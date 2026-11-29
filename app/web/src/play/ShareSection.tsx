import { TIERS, type TierId } from "@hebbel/contracts";
import { STAGE_NAMES } from "@hebbel/game-core";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ShareCard } from "../components";
import { buildShareText } from "../components/share-text";
import { isTierId } from "../components/tiers";
import {
  buildChallengeLink,
  type ChallengeState,
  type Comparison,
  compareRuns,
  INVALID_CHALLENGE_NOTE,
} from "./challenge";
import type { ShareEnv } from "./share-env";
import {
  INITIAL_SHARE_STATE,
  ShareModel,
  type ShareState,
} from "./share-model";

export interface ShareDeps {
  challenge: ChallengeState;
  env: ShareEnv;
  /** This page without its fragment, e.g. origin plus path. */
  linkBase: string;
  loadSnapshot: () => Promise<Blob>;
}

export interface ShareSectionInput {
  dayId: string;
  epoch: number;
  points: number;
  tiers: readonly TierId[];
  stage: 0 | 1 | 2 | 3 | 4;
  lossFrom: number;
  lossTo: number;
}

export const MANUAL_HINT = "Press and hold to copy.";
export const DOWNLOAD_NAME = "hebbel-network.png";

const mascotLine = (i: ShareSectionInput) =>
  `stage ${i.stage} (${STAGE_NAMES[i.stage]})`;

/** The pasteable text: tiers, size, stage and loss. Never answers. */
export function shareTextFor(i: ShareSectionInput): string {
  return buildShareText({
    epoch: i.epoch,
    gainedB: i.points,
    tiers: i.tiers,
    mascotLine: mascotLine(i),
    lossFrom: i.lossFrom,
    lossTo: i.lossTo,
  });
}

const IDLE_STORE = {
  subscribe: () => () => {},
  getState: (): ShareState => INITIAL_SHARE_STATE,
};

/** A strip of seven small squares, drawn from tiers only. */
export function Strip({
  tiers,
  label,
}: {
  tiers: readonly TierId[];
  label: string;
}) {
  return (
    <ol className="hb-strip" aria-label={label}>
      {Array.from({ length: 7 }, (_, i) => {
        const t = tiers[i];
        const tier = isTierId(t) ? TIERS[t] : null;
        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven slots
            key={i}
            className="hb-sq"
            data-filled={tier ? "true" : "false"}
            style={tier ? { background: tier.color } : undefined}
            aria-label={tier ? tier.name : "not answered"}
          >
            <span aria-hidden="true">{tier ? tier.glyph : "·"}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Shown on the intro when a valid challenge link was opened. */
export function ChallengeIntro({ challenge }: { challenge: ChallengeState }) {
  if (challenge.status === "invalid") {
    return (
      <p className="hb-note" role="status">
        {INVALID_CHALLENGE_NOTE}
      </p>
    );
  }
  if (challenge.status !== "ok") return null;
  return (
    <div className="hb-challenge">
      <p className="hb-hint">A friend sent a challenge: {challenge.points}B.</p>
      <Strip tiers={challenge.tiers} label="The challenger's seven tiers" />
    </div>
  );
}

const OUTCOME_TEXT: Record<Comparison["outcome"], string> = {
  ahead: "You're ahead.",
  behind: "They're ahead.",
  level: "All square.",
};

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
  return (
    <section className="hb-challenge" aria-label="Challenge result">
      <p className="hb-hint" role="status">
        {OUTCOME_TEXT[cmp.outcome]} You {cmp.minePoints}B, them{" "}
        {cmp.theirPoints}B.
      </p>
      <Strip tiers={tiers} label="Your seven tiers" />
      <Strip tiers={challenge.tiers} label="The challenger's seven tiers" />
      <p className="hb-note">
        Prompts won {cmp.perPrompt.filter((p) => p === "win").length}, lost{" "}
        {cmp.perPrompt.filter((p) => p === "lose").length}, tied{" "}
        {cmp.perPrompt.filter((p) => p === "tie").length}.
        {cmp.sameDay ? "" : " It was a different day, so the prompts differ."}
      </p>
    </section>
  );
}

function ManualField({ value, label }: { value: string; label: string }) {
  return (
    <div className="hb-manual">
      <label className="hb-note">
        {label} {MANUAL_HINT}
        <textarea
          className="hb-field"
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
  canShare,
  onCopyText,
  onCopyLink,
  onShare,
  onRetake,
}: {
  input: ShareSectionInput;
  deps: ShareDeps;
  state: ShareState;
  canShare: boolean;
  onCopyText: (text: string) => Promise<void>;
  onCopyLink: () => void;
  onShare: () => void;
  onRetake: () => void;
}) {
  const text = shareTextFor(input);
  const link = buildChallengeLink(deps.linkBase, input.dayId, input.tiers);
  const src = state.picture.status === "ready" ? state.picture.src : undefined;
  return (
    <div className="hb-sharebox">
      <ShareCard
        epoch={input.epoch}
        gainedB={input.points}
        tiers={input.tiers}
        mascotLine={mascotLine(input)}
        lossFrom={input.lossFrom}
        lossTo={input.lossTo}
        onCopy={onCopyText}
        {...(src ? { snapshotSrc: src } : {})}
      />
      {state.text === "manual" ? (
        <ManualField value={text} label="Copy didn't work here." />
      ) : null}
      <div className="hb-shareactions">
        {src ? (
          <a className="hb-btn" href={src} download={DOWNLOAD_NAME}>
            Save picture
          </a>
        ) : null}
        {state.picture.status !== "loading" ? (
          <button type="button" className="hb-btn" onClick={onRetake}>
            Retake picture
          </button>
        ) : null}
        {canShare ? (
          <button type="button" className="hb-btn" onClick={onShare}>
            Share
          </button>
        ) : null}
        {link ? (
          <button type="button" className="hb-btn" onClick={onCopyLink}>
            Copy challenge link
          </button>
        ) : null}
      </div>
      <p className="hb-note" role="status" aria-live="polite">
        {state.picture.status === "loading" ? "Taking a picture. " : ""}
        {state.picture.status === "none" ? "No picture this time. " : ""}
        {state.link === "copied" ? "Link copied. " : ""}
        {state.shared === "failed" ? "Sharing didn't work. " : ""}
      </p>
      {state.link === "manual" && link ? (
        <ManualField value={link} label="Copy didn't work here." />
      ) : null}
    </div>
  );
}

/** Epoch-end share: the card, the picture, copy with fallbacks and the challenge link. */
export function ShareSection({
  input,
  deps,
}: {
  input: ShareSectionInput;
  deps: ShareDeps;
}) {
  const [model, setModel] = useState<ShareModel | null>(null);
  useEffect(() => {
    const m = new ShareModel({
      env: deps.env,
      loadSnapshot: deps.loadSnapshot,
    });
    setModel(m);
    void m.takeSnapshot();
    return () => m.dispose();
  }, [deps.env, deps.loadSnapshot]);
  const store = model ?? IDLE_STORE;
  const state = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
  const link = buildChallengeLink(deps.linkBase, input.dayId, input.tiers);
  const text = shareTextFor(input);
  return (
    <ShareSectionView
      input={input}
      deps={deps}
      state={state}
      canShare={model?.canShare ?? false}
      onCopyText={async (t) => {
        if (!model || !(await model.copyText(t))) throw new Error("copy");
      }}
      onCopyLink={() => {
        if (model && link) void model.copyLink(link);
      }}
      onShare={() => {
        if (model)
          void model.share({
            title: "Hebbel",
            text,
            ...(link ? { url: link } : {}),
          });
      }}
      onRetake={() => {
        void model?.takeSnapshot();
      }}
    />
  );
}
