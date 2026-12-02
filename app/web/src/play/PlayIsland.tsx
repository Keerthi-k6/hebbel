import type { SceneRenderer } from "@hebbel/contracts";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createAudio } from "../audio";
import { createApiClient } from "../game/api";
import {
  createSessionController,
  type SessionController,
} from "../game/session";
import { NO_CHALLENGE, readChallenge } from "./challenge";
import { PlayDirector } from "./director";
import { type PlayActions, PlayView, type SoundControls } from "./PlayView";
import type { ShareDeps } from "./ShareSection";
import { browserStorage, readTotals } from "./saved";
import { DPR_CAP, startScene } from "./scene";
import { browserShareEnv } from "./share-env";
import { renderSharePicture } from "./share-picture";
import "./play.css";

/** The audio module instance (the Web Audio engine behind the director's interface). */
type AudioModule = ReturnType<typeof createAudio>;

interface Runtime {
  controller: SessionController;
  director: PlayDirector;
  audio: AudioModule;
}

/** A box in viewport coordinates, as the DOM reports it. */
interface DevBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One text line of the result sheet and its box (P1-67). */
interface SheetLine {
  part:
    | "tier"
    | "answer"
    | "points"
    | "loss"
    | "line"
    | "explanation"
    | "rarity"
    | "source";
  box: DevBox;
}

/** The result sheet's boxes, so a browser session can assert no line overlaps (P1-67). */
interface SheetGeometry {
  /** The sheet itself. */
  content: DevBox | null;
  /** The scrolling body box. */
  body: DevBox | null;
  /** The Continue row box. */
  continueRow: DevBox | null;
  /** Every text line present, top to bottom. */
  lines: SheetLine[];
}

/** The numbers the layout geometry checks use, from the renderer's dev aid. */
interface PlayGeometry {
  width: number;
  height: number;
  insets: { top: number; bottom: number };
  free: { x0: number; x1: number; y0: number; y1: number };
  box: { x0: number; x1: number; y0: number; y1: number };
  minNodeRadius: number;
  mascot: { x: number; y: number; cell: number };
  stretch: number;
  /** Height of the result sheet in the dock, or null while it is closed. */
  sheetHeight: number | null;
  /** The sheet's boxes (P1-67), or null while it is closed. */
  sheet: SheetGeometry | null;
}

interface HebbelPlayHandle {
  geometry(): PlayGeometry;
}

interface HandleHost {
  __hebbelPlay?: HebbelPlayHandle;
}

/** The sheet's text lines, in reading order, with the selectors that find them (P1-67). */
const SHEET_PARTS = [
  ["tier", ".hb-rtier, .hb-vtier"],
  ["answer", ".hb-rans, .hb-vans"],
  ["points", ".hb-rpts, .hb-vpts"],
  ["loss", ".hb-rloss"],
  ["line", ".hb-rline, .hb-vquip"],
  ["explanation", ".hb-rexp, .hb-vexp"],
  ["rarity", ".hb-rrare, .hb-vrare"],
  ["source", ".hb-rsrc, .hb-vsrc"],
] as const;

function domBox(el: Element | null): DevBox | null {
  const r = el?.getBoundingClientRect();
  return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
}

/** Reads the sheet's boxes straight from the live DOM (P1-67). */
function sheetGeometry(sheet: HTMLElement): SheetGeometry {
  const lines: SheetLine[] = [];
  for (const [part, sel] of SHEET_PARTS) {
    const box = domBox(sheet.querySelector(sel));
    if (box) lines.push({ part, box });
  }
  return {
    content: domBox(sheet),
    body: domBox(sheet.querySelector(".hb-rbody, .hb-vbody")),
    continueRow: domBox(sheet.querySelector(".hb-cta, .hb-vnext")),
    lines,
  };
}

/** Dev only (P1-56): the geometry handle Playwright asserts in a real browser. */
function installPlayHandle(
  renderer: SceneRenderer,
  sheetHost: () => HTMLElement | null,
): () => void {
  const geometry = (): PlayGeometry => {
    const withGeometry = renderer as SceneRenderer & {
      getGeometry?: () => Omit<PlayGeometry, "sheetHeight" | "sheet">;
    };
    const g = withGeometry.getGeometry?.();
    const sheetEl = sheetHost();
    const sheet = sheetEl ? sheetGeometry(sheetEl) : null;
    return {
      width: g?.width ?? 0,
      height: g?.height ?? 0,
      insets: g?.insets ?? { top: 0, bottom: 0 },
      free: g?.free ?? { x0: 0, x1: 0, y0: 0, y1: 0 },
      box: g?.box ?? { x0: 0, x1: 0, y0: 0, y1: 0 },
      minNodeRadius: g?.minNodeRadius ?? 0,
      mascot: g?.mascot ?? { x: 0, y: 0, cell: 0 },
      stretch: g?.stretch ?? 1,
      sheetHeight:
        sheet?.content && sheet.content.height > 0
          ? sheet.content.height
          : null,
      sheet,
    };
  };
  const host = window as unknown as HandleHost;
  host.__hebbelPlay = { geometry };
  return () => {
    if (host.__hebbelPlay?.geometry === geometry) delete host.__hebbelPlay;
  };
}

function systemReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

interface AudioDevHandle {
  log(): ReturnType<AudioModule["log"]>;
  ready(): boolean;
}

interface AudioDevHost {
  __hebbelAudio?: AudioDevHandle;
}

/** Dev only (P1-58): the cue log and readiness, so Playwright can check the order of the cues. */
function installAudioDev(audio: AudioModule): () => void {
  const handle: AudioDevHandle = {
    log: () => audio.log(),
    ready: () => audio.ready(),
  };
  const host = window as unknown as AudioDevHost;
  host.__hebbelAudio = handle;
  return () => {
    if (host.__hebbelAudio === handle) delete host.__hebbelAudio;
  };
}

function Playing({ rt }: { rt: Runtime }) {
  const { controller, director, audio } = rt;
  const view = useSyncExternalStore(
    director.subscribe,
    director.getView,
    director.getView,
  );
  const [style, setStyle] = useState(audio.getStyle());
  const sound = useMemo<SoundControls>(
    () => ({
      style,
      onStyleChange: (next) => {
        audio.setStyle(next);
        setStyle(audio.getStyle());
      },
    }),
    [audio, style],
  );
  const actions: PlayActions = {
    start: () => void controller.start(),
    title: () => controller.toTitle(),
    result: () => controller.showResult(),
    recap: () => controller.showRecap(),
    next: () => controller.continue(),
    submit: (text) => void director.submit(text),
    retry: () => void controller.retry(),
    dismissSuggestion: () => controller.dismissSuggestion(),
    skip: () => controller.skipAnimation(),
    replay: () => director.replay(),
    settings: (patch) => controller.setSettings(patch),
  };
  const share = useMemo<ShareDeps>(
    () => ({
      // Read once. The fragment stays in the browser: no request carries it.
      challenge:
        typeof window === "undefined"
          ? NO_CHALLENGE
          : readChallenge(window.location.hash),
      env: browserShareEnv(),
      linkBase:
        typeof window === "undefined"
          ? ""
          : `${window.location.origin}${window.location.pathname}`,
      loadSnapshot: (spec) => renderSharePicture(spec),
    }),
    [],
  );
  return <PlayView view={view} actions={actions} share={share} sound={sound} />;
}

/** The playable page: a full-viewport scene behind the floating interface. */
export default function PlayIsland() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const [rt, setRt] = useState<Runtime | null>(null);

  useEffect(() => {
    const host = sceneRef.current;
    if (!host) return;
    let cancelled = false;
    let stopResize: (() => void) | null = null;
    let removeHandle: (() => void) | null = null;
    let removeAudioDev: (() => void) | null = null;
    let renderer: Awaited<ReturnType<typeof startScene>> = null;
    const storage = browserStorage();
    const reducedMotion = systemReducedMotion();
    const controller = createSessionController({
      api: (sessionId) => createApiClient({ sessionId }),
      storage,
      clock: () => Date.now(),
    });
    // Sound starts only after the first tap: the gesture unlock below arms on mount (P1-58).
    const audio = createAudio();
    const director = new PlayDirector({
      controller,
      readTotals: () => readTotals(storage),
      reducedMotion,
      audio,
    });
    const detachUnlock = audio.attachGestureUnlock(window);
    director.attach();
    setRt({ controller, director, audio });
    void controller.start();

    const saved = readTotals(storage);
    void startScene(host, {
      quality: saved.reduceEffects ? "low" : "high",
      reducedMotion: reducedMotion || saved.reduceEffects,
      debug: import.meta.env.DEV,
    }).then((r) => {
      if (cancelled) {
        r?.dispose();
        return;
      }
      if (!r) {
        director.setSceneFailed();
        return;
      }
      renderer = r;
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
      director.setRenderer(r);
      // Dev only: the geometry handle for the Playwright checks (P1-56). Dead code in production.
      if (import.meta.env.DEV) {
        removeHandle = installPlayHandle(r, () =>
          document.querySelector<HTMLElement>(
            ".hb-verdict, .hb-reveal.hb-sheet",
          ),
        );
        // Dev only: the audio cue log for the Playwright checks (P1-58). Dead code in production.
        removeAudioDev = installAudioDev(audio);
      }
    });

    return () => {
      cancelled = true;
      stopResize?.();
      removeHandle?.();
      removeAudioDev?.();
      detachUnlock();
      director.dispose();
      controller.dispose();
      audio.dispose();
      renderer?.dispose();
    };
  }, []);

  return (
    <div className="hb-play">
      <div id="game" className="hb-scene" ref={sceneRef} aria-hidden="true" />
      {rt ? <Playing rt={rt} /> : null}
    </div>
  );
}
