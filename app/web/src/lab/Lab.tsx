import { stageFor } from "@hebbel/game-core";
import type { CanvasRenderer } from "@hebbel/renderer-canvas";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Controls,
  FloatingLayout,
  HebbelRoot,
  Hud,
  InputBar,
  PromptCard,
  ResultCard,
} from "../components";
import { DPR_CAP, startScene } from "../play/scene";
import {
  BATCHES,
  cardFor,
  epochSummary,
  LAB_MODEL_B,
  LAB_PROMPTS,
  labNetwork,
  PROMPT_SECONDS,
  pointsOf,
  stripAt,
} from "./fixtures";
import type { FrameStats } from "./frameStats";
import { type HandleHost, installHandle } from "./handle";
import { LabDrawer } from "./LabDrawer";
import { LabGallery } from "./LabGallery";
import { LabController, type LabOptions } from "./labController";
import "../play/play.css";
import "./lab.css";

const FRAME_POLL_MS = 500;

/** The dev lab: the real scene and interface on fixtures, plus a controls drawer. Dev only. */
export default function Lab() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const [controller, setController] = useState<LabController | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [frame, setFrame] = useState<FrameStats | null>(null);
  const [tunnelKind, setTunnelKind] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [card, setCard] = useState(false);
  const [epochEnd, setEpochEnd] = useState(false);

  useEffect(() => {
    const host = sceneRef.current;
    if (!host) return;
    let cancelled = false;
    let stopResize: (() => void) | null = null;
    let stopPoll: (() => void) | null = null;
    let removeHandle: (() => void) | null = null;
    let created: CanvasRenderer | null = null;
    let ctl: LabController | null = null;
    const reduced = (() => {
      try {
        return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch {
        return false;
      }
    })();
    void startScene(
      host,
      { quality: "high", reducedMotion: reduced, debug: true },
      async () => {
        const mod = await import("@hebbel/renderer-canvas");
        created = await mod.createCanvasRenderer({
          camera: "first-person",
          debug: true,
        });
        return created;
      },
    ).then((r) => {
      if (cancelled) {
        r?.dispose();
        return;
      }
      if (!r || !created) {
        setFailed(true);
        return;
      }
      const renderer: CanvasRenderer = created;
      rendererRef.current = renderer;
      const fit = () =>
        r.resize(
          host.clientWidth,
          host.clientHeight,
          Math.min(window.devicePixelRatio || 1, DPR_CAP),
        );
      fit();
      if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(fit);
        ro.observe(host);
        stopResize = () => ro.disconnect();
      }
      ctl = new LabController(renderer, { now: () => performance.now() });
      const poll = setInterval(() => {
        setFrame(renderer.getTunnelDebug() ?? null);
        setTunnelKind(renderer.getTunnelInfo().kind);
      }, FRAME_POLL_MS);
      stopPoll = () => clearInterval(poll);
      if (import.meta.env.DEV) {
        removeHandle = installHandle(
          window as unknown as HandleHost,
          ctl,
          () => renderer.getTunnelInfo().kind,
        );
      }
      setController(ctl);
    });
    return () => {
      cancelled = true;
      stopResize?.();
      stopPoll?.();
      removeHandle?.();
      ctl?.dispose();
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  return (
    <div className="hb-play lab-page">
      <div className="hb-scene" ref={sceneRef} aria-hidden="true" />
      {failed ? (
        <p className="lab-error lab-fail" role="alert">
          The scene did not start. Is 2D canvas available?
        </p>
      ) : null}
      {controller ? (
        <Running
          controller={controller}
          renderer={rendererRef}
          open={open}
          setOpen={setOpen}
          frame={frame}
          tunnelKind={tunnelKind}
          draft={draft}
          setDraft={setDraft}
          card={card}
          setCard={setCard}
          epochEnd={epochEnd}
          setEpochEnd={setEpochEnd}
        />
      ) : null}
    </div>
  );
}

interface RunningProps {
  controller: LabController;
  renderer: { current: CanvasRenderer | null };
  open: boolean;
  setOpen: (f: (o: boolean) => boolean) => void;
  frame: FrameStats | null;
  tunnelKind: string | null;
  draft: string;
  setDraft: (s: string) => void;
  card: boolean;
  setCard: (on: boolean) => void;
  epochEnd: boolean;
  setEpochEnd: (on: boolean) => void;
}

function Running(p: RunningProps) {
  const { controller: c } = p;
  const snap = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const o: LabOptions = snap.options;
  const last = snap.last;
  const showCard = p.card && last !== null && !snap.playing;
  const position = showCard && last ? last.position : snap.position;
  const played = showCard && last ? last.tier : null;
  const strip = p.epochEnd
    ? stripAt(BATCHES + 1, null)
    : stripAt(position, played);
  const today = pointsOf(strip);
  const loss =
    showCard && last ? last.after.loss : labNetwork(snap.position).loss;

  const play = async () => {
    p.setCard(false);
    p.setDraft("");
    const batch = await c.playBatch();
    p.setCard(batch !== null);
  };
  const next = async () => {
    p.setCard(false);
    if (last && last.position === BATCHES) {
      p.setEpochEnd(true);
      await c.playEpochEnd(epochSummary());
      p.setEpochEnd(false);
    }
  };
  const replay = async () => {
    p.setCard(false);
    const batch = await c.replay();
    p.setCard(batch !== null);
  };

  return (
    <>
      <HebbelRoot reduceEffects={o.reduceEffects}>
        <FloatingLayout
          top={
            <Hud
              modelB={LAB_MODEL_B + today}
              todayB={today}
              strip={strip}
              epoch={1}
              batch={strip.filter((t) => t !== null).length}
              loss={loss}
            />
          }
          center={
            showCard && last ? (
              <ResultCard
                result={cardFor(last.tier)}
                mascotStage={
                  o.stage === "model" ? stageFor(LAB_MODEL_B) : o.stage
                }
                onContinue={() => void next()}
              />
            ) : null
          }
          bottom={
            <>
              {!showCard && !p.epochEnd ? (
                <>
                  <PromptCard
                    position={snap.position}
                    text={LAB_PROMPTS[snap.position - 1] ?? ""}
                  />
                  <InputBar
                    value={p.draft}
                    onChange={p.setDraft}
                    onSubmit={() => {
                      if (p.draft.trim() !== "") void play();
                    }}
                    secondsLeft={PROMPT_SECONDS}
                    totalSeconds={PROMPT_SECONDS}
                    busy={snap.playing}
                  />
                </>
              ) : null}
              <Controls
                onReplay={() => void replay()}
                onSkip={() => c.skip()}
                canSkip={snap.playing}
                fast={o.fast}
                onFastChange={(fast) => c.setOptions({ fast })}
                reduceEffects={o.reduceEffects}
                onReduceEffectsChange={(reduceEffects) =>
                  c.setOptions({ reduceEffects })
                }
                waitForContinue
                onWaitForContinueChange={() => {}}
              />
            </>
          }
        />
      </HebbelRoot>
      <LabDrawer
        open={p.open}
        onToggle={() => p.setOpen((v) => !v)}
        snapshot={snap}
        frame={p.frame}
        tunnelKind={p.tunnelKind}
        onChange={(patch) => c.setOptions(patch)}
        onPlay={() => void play()}
        onSkip={() => c.skip()}
        onReset={() => {
          p.setCard(false);
          p.setEpochEnd(false);
          c.reset();
        }}
        onSheet={(on) => c.setSheet(on)}
      />
      <LabGallery reduceEffects={o.reduceEffects} />
    </>
  );
}
