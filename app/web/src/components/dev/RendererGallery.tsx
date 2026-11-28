import { type SceneRenderer, TIER_IDS, type TierId } from "@hebbel/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { BatchController, type LogLine } from "./batchController";
import { fakeMascot, fakeNetwork, galleryOptions } from "./fixtures";
import { isBuilt, VARIANTS, type VariantId } from "./variants";

type Status = "idle" | "loading" | "ready" | "error";

/** Dev-only. Mounts one renderer at a time through SceneRenderer with fixed fake data. */
export default function RendererGallery() {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const runRef = useRef(0); // guards against stale async mounts
  // The first built renderer mounts on page load, so the animation needs no click.
  const [active, setActive] = useState<VariantId | null>(
    VARIANTS.find(isBuilt)?.id ?? null,
  );
  const controllerRef = useRef<BatchController | null>(null);
  const [paused, setPaused] = useState(false);
  const optionsRef = useRef({
    tier: "baseline" as TierId,
    deadEnd: false,
    reduced: false,
  });
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("Loading the renderer.");
  const [reduced, setReduced] = useState(false);
  const [tier, setTier] = useState<TierId>("baseline");
  const [deadEnd, setDeadEnd] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [fps, setFps] = useState<number | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);

  const teardown = useCallback(() => {
    runRef.current += 1;
    controllerRef.current?.dispose();
    rendererRef.current?.dispose();
    rendererRef.current = null;
    if (hostRef.current) hostRef.current.replaceChildren();
    setPlaying(false);
    setFps(null);
  }, []);

  useEffect(() => {
    const variant = VARIANTS.find((v) => v.id === active);
    const host = hostRef.current;
    if (!variant?.load || !host) return;
    const run = ++runRef.current;
    setStatus("loading");
    setMessage(`Loading ${variant.id}.`);
    setLog([]);
    let observer: ResizeObserver | null = null;
    (async () => {
      try {
        const renderer = await variant.load?.();
        if (!renderer || run !== runRef.current) {
          renderer?.dispose();
          return;
        }
        await renderer.mount(host, galleryOptions(reduced));
        if (run !== runRef.current) {
          renderer.dispose();
          return;
        }
        rendererRef.current = renderer;
        renderer.onFrameStats?.((s) => setFps(Math.round(s.fps)));
        const fit = () =>
          renderer.resize(
            host.clientWidth,
            host.clientHeight,
            Math.min(window.devicePixelRatio || 1, 2),
          );
        fit();
        observer = new ResizeObserver(fit);
        observer.observe(host);
        renderer.setNetwork(fakeNetwork());
        renderer.setMascot(fakeMascot);
        setStatus("ready");
        setMessage(`${variant.id} is mounted.`);
      } catch (err) {
        if (run !== runRef.current) return;
        setStatus("error");
        setMessage(
          `${variant.id} did not start: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    })();
    return () => {
      observer?.disconnect();
      teardown();
    };
  }, [active, reduced, teardown]);

  const reset = () => {
    const r = rendererRef.current;
    if (!r) return;
    r.setNetwork(fakeNetwork());
    r.setMascot(fakeMascot);
    setLog([]);
  };

  optionsRef.current = { tier, deadEnd, reduced };

  // One controller per mounted renderer. It loops demo batches until paused.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (status !== "ready" || !renderer) return;
    const controller = new BatchController(renderer, {
      now: () => performance.now(),
      sleep: (ms, signal) =>
        new Promise<void>((resolve) => {
          if (signal.aborted) return resolve();
          const id = setTimeout(resolve, ms);
          signal.addEventListener("abort", () => {
            clearTimeout(id);
            resolve();
          });
        }),
      onLog: (lines) => setLog([...lines]),
      onStatus: setMessage,
      onPlaying: setPlaying,
      onLoopStopped: () => setPaused(true),
    });
    controller.setOptions(optionsRef.current);
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [status]);

  useEffect(() => {
    controllerRef.current?.setOptions({ tier, deadEnd, reduced });
  }, [tier, deadEnd, reduced]);

  useEffect(() => {
    if (status !== "ready" || paused) return;
    void controllerRef.current?.startLoop();
  }, [status, paused]);

  const pause = () => {
    setPaused(true);
    controllerRef.current?.pause();
  };

  const play = () => {
    const c = controllerRef.current;
    if (!c) return;
    setPaused(true);
    void c.playOnce();
  };

  const ready = status === "ready";
  const btn =
    "rounded border border-hebbel-accent px-3 py-1 text-hebbel-accent disabled:opacity-40";

  return (
    <section className="grid gap-4">
      <ul className="flex flex-wrap gap-2" aria-label="Renderer variants">
        {VARIANTS.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              className={btn}
              disabled={!isBuilt(v)}
              aria-pressed={active === v.id}
              onClick={() => setActive(v.id)}
            >
              {v.id}
              {isBuilt(v) ? "" : " (not built yet)"}
            </button>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={btn}
          disabled={!ready || paused}
          onClick={pause}
        >
          Pause
        </button>
        <button
          type="button"
          className={btn}
          disabled={!ready || !paused}
          onClick={() => setPaused(false)}
        >
          Resume loop
        </button>
        <button type="button" className={btn} disabled={!ready} onClick={play}>
          Play batch
        </button>
        <button
          type="button"
          className={btn}
          disabled={!ready || playing}
          onClick={reset}
        >
          Reset
        </button>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={reduced}
            onChange={(e) => setReduced(e.target.checked)}
          />
          Reduced motion
        </label>
        <label className="flex items-center gap-2">
          Tier
          <select
            className="bg-hebbel-bg"
            value={tier}
            onChange={(e) => setTier(e.target.value as TierId)}
          >
            {TIER_IDS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={deadEnd}
            onChange={(e) => setDeadEnd(e.target.checked)}
          />
          Dead end
        </label>
      </div>

      <div className="mx-auto w-full max-w-5xl rounded-lg border-2 border-hebbel-accent p-3 md:p-5">
        <div
          ref={hostRef}
          className="relative mx-auto aspect-[390/844] w-[390px] max-w-full overflow-hidden rounded border border-hebbel-accent md:aspect-video md:w-full"
        />
        <p role="status" aria-live="polite" className="mt-3">
          {message}
        </p>
      </div>

      <div>
        <p>Frame rate: {fps === null ? "no data" : `${fps} fps`}</p>
        <h2 className="mt-2 text-lg">Hook calls</h2>
        {log.length === 0 ? (
          <p>None yet.</p>
        ) : (
          <ol className="list-decimal pl-6 font-mono text-sm">
            {log.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only log
              <li key={i}>
                {l.ms} ms: {l.text}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
