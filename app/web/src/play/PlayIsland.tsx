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
    });

    return () => {
      cancelled = true;
      stopResize?.();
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
