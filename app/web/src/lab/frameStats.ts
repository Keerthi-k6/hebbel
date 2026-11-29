export interface FrameStats {
  p50: number;
  p95: number;
  p99: number;
  frames: number;
}

const ms = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "?");

/** The frame-rate line. The fps figure is an estimate from the median frame time. */
export function frameText(stats: FrameStats | undefined | null): string {
  if (!stats || !(stats.frames > 0)) return "Frame rate: no data yet.";
  const fps = stats.p50 > 0 ? Math.round(1000 / stats.p50) : 0;
  return `Frame rate: about ${fps} fps (estimate). Frame time p50 ${ms(stats.p50)} ms, p95 ${ms(stats.p95)} ms, p99 ${ms(stats.p99)} ms, over ${stats.frames} frames.`;
}
