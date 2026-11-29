/**
 * The deep-space wall texture, painted once into a byte array (no canvas, so it
 * runs anywhere). Channels: red = synapse filaments and star dust, green =
 * nebula glow, blue = soft neurons with a bright core. It tiles in both axes.
 */

export const WALL_SIZE = 256;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Add a soft round blob into one channel, wrapping at the edges so the tile repeats. */
function blob(
  px: Uint8Array,
  ch: number,
  x: number,
  y: number,
  r: number,
  amp: number,
  core: number,
): void {
  const n = WALL_SIZE;
  const r2 = r * r;
  const x0 = Math.floor(x - r);
  const y0 = Math.floor(y - r);
  const size = Math.ceil(r * 2) + 1;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const dx = x0 + i - x;
      const dy = y0 + j - y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      const t = Math.sqrt(d2) / r;
      const f =
        t < core ? 1 - t * (0.65 / core) : 0.35 * (1 - (t - core) / (1 - core));
      const xi = (((x0 + i) % n) + n) % n;
      const yi = (((y0 + j) % n) + n) % n;
      const o = (yi * n + xi) * 4 + ch;
      px[o] = Math.min(255, (px[o] ?? 0) + Math.round(255 * amp * f));
    }
  }
}

export function buildWallTexture(seed = 4242): Uint8Array {
  const n = WALL_SIZE;
  const px = new Uint8Array(n * n * 4);
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
  const rnd = seeded(seed);
  for (let i = 0; i < 9; i++)
    blob(px, 1, rnd() * n, rnd() * n, 35 + rnd() * 55, 0.22 + rnd() * 0.3, 0.3);
  const nodes: Array<[number, number]> = [];
  for (let i = 0; i < 22; i++) {
    const x = rnd() * n;
    const y = rnd() * n;
    const r = 3 + rnd() * 5;
    nodes.push([x, y]);
    blob(px, 2, x, y, r * 2.2, 0.9, 0.22);
    blob(px, 2, x, y, r * 0.5, 1, 0.5);
  }
  // Synapses: thin curved filaments between nearby neurons, stamped as tiny dots.
  for (const a of nodes) {
    for (let j = 0; j < 2; j++) {
      const b = nodes[Math.floor(rnd() * nodes.length)];
      if (!b || a === b || Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > 130)
        continue;
      const mx = (a[0] + b[0]) / 2 + (rnd() - 0.5) * 40;
      const my = (a[1] + b[1]) / 2 + (rnd() - 0.5) * 40;
      const al = 0.35 + rnd() * 0.5;
      for (let s = 0; s <= 40; s++) {
        const t = s / 40;
        const u = 1 - t;
        blob(
          px,
          0,
          u * u * a[0] + 2 * u * t * mx + t * t * b[0],
          u * u * a[1] + 2 * u * t * my + t * t * b[1],
          1.6,
          al,
          0.5,
        );
      }
    }
  }
  for (let i = 0; i < 60; i++) {
    const o = (Math.floor(rnd() * n) * n + Math.floor(rnd() * n)) * 4;
    px[o] = Math.min(
      255,
      (px[o] ?? 0) + Math.round(255 * (0.2 + rnd() * 0.45)),
    );
  }
  return px;
}
