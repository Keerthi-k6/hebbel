import type { SceneRenderer } from "@hebbel/contracts";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { ResultCard, type ResultCardData } from "../components/ResultCard";
import {
  playSampleRun,
  SAMPLE_CARD_MS,
  SAMPLE_START_MASCOT,
  skipSampleAnimation,
} from "./sample-run";
import { type SceneLoader, startScene } from "./scene";

/**
 * The fly-through screen (D-067): the seven scripted batches play on their own scene while
 * the real result cards dock at the bottom, then the board is restored and the page returns
 * to the title. Copy is pinned to the brief's Sample run row in ops/design-brief-v9.md.
 * The player's own run is never touched: no controller, no storage write, no API call.
 */

export const SAMPLE_WATCH_LABEL = "Watch the fly-through";
export const SAMPLE_LEDE = "See how a quiet board learns to light up.";
export const SAMPLE_BACK_LABEL = "Back to title";
/** The brief's Flight row: the same label the game uses for its own skip. */
export const SAMPLE_SKIP_LABEL = "Skip animation";

/** The scene options for the fly-through: reduce effects drops the quality and the motion. */
export function sampleSceneOptions(reducedMotion: boolean) {
  return {
    quality: reducedMotion ? ("low" as const) : ("high" as const),
    reducedMotion,
    debug: false,
  };
}

function systemReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const OVERLAY: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 40,
  display: "flex",
  flexDirection: "column",
  background: "#05080a",
};

const SCENE: CSSProperties = {
  position: "relative",
  flex: 1,
  minHeight: 0,
};

const DOCK: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 10,
  padding: "12px 16px calc(12px + env(safe-area-inset-bottom))",
};

const LEDE: CSSProperties = {
  margin: 0,
  textAlign: "center",
};

const ACTIONS: CSSProperties = {
  display: "flex",
  gap: 10,
  justifyContent: "center",
};

export interface SampleRunProps {
  /** Back to the title, from the key or when the fly-through has played out. */
  onClose(): void;
  /** Tests inject a fake scene here; the page loads the real canvas renderer. */
  load?: SceneLoader;
  /** Reduce effects: the setting, or the system reduced-motion preference when unset. */
  reducedMotion?: boolean;
  /** The pause on each card, and before the return to the title (estimate). Tests pass 0. */
  cardMs?: number;
}

export function SampleRun({
  onClose,
  load,
  reducedMotion,
  cardMs = SAMPLE_CARD_MS,
}: SampleRunProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const skippedRef = useRef(false);
  const [card, setCard] = useState<ResultCardData | null>(null);
  const [stage, setStage] = useState(SAMPLE_START_MASCOT.stage);
  const [skipped, setSkipped] = useState(false);
  // The close callback lives in a ref: the fly-through runs once per mount, and a fresh
  // arrow from the parent on every render must not restart it.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let renderer: SceneRenderer | null = null;
    let returnTimer: ReturnType<typeof setTimeout> | null = null;
    const reduce = reducedMotion ?? systemReducedMotion();
    void (async () => {
      renderer = await startScene(host, sampleSceneOptions(reduce), load);
      if (cancelled) {
        renderer?.dispose();
        return;
      }
      rendererRef.current = renderer;
      await playSampleRun(renderer, {
        wait: (ms) =>
          new Promise<void>((resolve) =>
            setTimeout(resolve, skippedRef.current ? 0 : ms),
          ),
        onBatch: () => {
          if (!cancelled) setCard(null);
        },
        onCard: (batch, mascot) => {
          if (cancelled) return;
          setStage(mascot.stage);
          setCard(batch.card);
        },
        aborted: () => cancelled,
      });
      if (cancelled) return;
      // The fly-through has played out: back to the title after one beat (estimate).
      returnTimer = setTimeout(() => {
        if (!cancelled) closeRef.current();
      }, cardMs);
    })();
    return () => {
      cancelled = true;
      if (returnTimer) clearTimeout(returnTimer);
      rendererRef.current = null;
      renderer?.dispose();
    };
  }, [cardMs, load, reducedMotion]);

  const skip = () => {
    skippedRef.current = true;
    setSkipped(true);
    skipSampleAnimation(rendererRef.current);
  };

  return (
    <section
      className="hb-samplerun"
      style={OVERLAY}
      aria-label={SAMPLE_WATCH_LABEL}
    >
      <div
        ref={hostRef}
        className="hb-scene"
        style={SCENE}
        aria-hidden="true"
      />
      <div className="hb-samplerundock" style={DOCK}>
        <p className="hb-samplerunlede" style={LEDE}>
          {SAMPLE_LEDE}
        </p>
        {card ? <ResultCard result={card} mascotStage={stage} /> : null}
        <div className="hb-samplerunactions" style={ACTIONS}>
          <button
            type="button"
            className="hb-btn hb-k-secondary"
            onClick={skip}
            disabled={skipped}
          >
            {SAMPLE_SKIP_LABEL}
          </button>
          <button
            type="button"
            className="hb-btn hb-k-secondary"
            onClick={onClose}
          >
            {SAMPLE_BACK_LABEL}
          </button>
        </div>
      </div>
    </section>
  );
}
