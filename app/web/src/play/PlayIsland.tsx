import type { SceneRenderer } from "@hebbel/contracts";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createApiClient } from "../game/api";
import {
  createSessionController,
  type SessionController,
} from "../game/session";
import { NO_CHALLENGE, readChallenge } from "./challenge";
import { PlayDirector } from "./director";
import { type PlayActions, PlayView } from "./PlayView";
import type { ShareDeps } from "./ShareSection";
import { browserStorage, readTotals } from "./saved";
import { DPR_CAP, startScene } from "./scene";
import { browserShareEnv } from "./share-env";
import "./play.css";

interface Runtime {
  controller: SessionController;
  director: PlayDirector;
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
}

interface HebbelPlayHandle {
  geometry(): PlayGeometry;
}

interface HandleHost {
  __hebbelPlay?: HebbelPlayHandle;
}

/** Dev only (P1-56): the geometry handle Playwright asserts in a real browser. */
function installPlayHandle(
  renderer: SceneRenderer,
  sheetHost: () => HTMLElement | null,
): () => void {
  const geometry = (): PlayGeometry => {
    const withGeometry = renderer as SceneRenderer & {
      getGeometry?: () => Omit<PlayGeometry, "sheetHeight">;
    };
    const g = withGeometry.getGeometry?.();
    const sheet = sheetHost()?.getBoundingClientRect();
    return {
      width: g?.width ?? 0,
      height: g?.height ?? 0,
      insets: g?.insets ?? { top: 0, bottom: 0 },
      free: g?.free ?? { x0: 0, x1: 0, y0: 0, y1: 0 },
      box: g?.box ?? { x0: 0, x1: 0, y0: 0, y1: 0 },
      minNodeRadius: g?.minNodeRadius ?? 0,
      mascot: g?.mascot ?? { x: 0, y: 0, cell: 0 },
      stretch: g?.stretch ?? 1,
      sheetHeight: sheet && sheet.height > 0 ? sheet.height : null,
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

function Playing({ rt }: { rt: Runtime }) {
  const { controller, director } = rt;
  const view = useSyncExternalStore(
    director.subscribe,
    director.getView,
    director.getView,
  );
  const actions: PlayActions = {
    start: () => void controller.start(),
    next: () => controller.continue(),
    submit: (text) => void director.submit(text),
    retry: () => void controller.retry(),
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
      loadSnapshot: () => director.snapshot(),
    }),
    [director],
  );
  return <PlayView view={view} actions={actions} share={share} />;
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
    let renderer: Awaited<ReturnType<typeof startScene>> = null;
    const storage = browserStorage();
    const reducedMotion = systemReducedMotion();
    const controller = createSessionController({
      api: (sessionId) => createApiClient({ sessionId }),
      storage,
      clock: () => Date.now(),
    });
    const director = new PlayDirector({
      controller,
      readTotals: () => readTotals(storage),
      reducedMotion,
    });
    director.attach();
    setRt({ controller, director });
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
          document.querySelector<HTMLElement>(".hb-reveal.hb-sheet"),
        );
      }
    });

    return () => {
      cancelled = true;
      stopResize?.();
      removeHandle?.();
      director.dispose();
      controller.dispose();
      renderer?.dispose();
    };
  }, []);

  return (
    <div className="hb-play">
      <div className="hb-scene" ref={sceneRef} aria-hidden="true" />
      {rt ? <Playing rt={rt} /> : null}
    </div>
  );
}
