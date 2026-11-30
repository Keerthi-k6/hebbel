import { easeSine } from "./tunnel/easing";

/**
 * The Follow the signal camera, ported from docs/demo/hebbel-terminal.html (D-068): the pure
 * route and pose maths only, no canvas. The spline runs through the lit neurons and ends at
 * the mascot; the camera trails the glowing signal head just behind it.
 *
 * Everything here is deterministic: the same node list gives the same route, pose and camera,
 * which chase.test.ts pins. The world is unit-agnostic: the caller feeds points in the demo's
 * world units (one layer gap is 135), so the page's constants keep their meaning.
 */

export type Vec3 = readonly [number, number, number];
export type MutableVec3 = [number, number, number];

export function vsub(a: Vec3, b: Vec3): MutableVec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function vadd(a: Vec3, b: Vec3): MutableVec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function vsc(a: Vec3, s: number): MutableVec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function vdot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vcross(a: Vec3, b: Vec3): MutableVec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function vlen(a: Vec3): number {
  return Math.sqrt(vdot(a, a));
}

export function vnorm(a: Vec3, fb: Vec3 = [1, 0, 0]): MutableVec3 {
  const l = vlen(a);
  return l < 1e-6 ? [...fb] : [a[0] / l, a[1] / l, a[2] / l];
}

export function vlerp(a: Vec3, b: Vec3, t: number): MutableVec3 {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/** The page's chase constants, pinned by the tests. */
export const CHASE = {
  /** How far the camera trails the signal head, in world units (the page's 52). */
  camLag: 52,
  /** The camera's offset from the trail point: up and out of the route plane. */
  camLift: [0, 20, 9] as Vec3,
  /** How far ahead of the head the camera looks, in world units. */
  camAhead: 34,
  /** The look target's lift, so the route sits low in the frame. */
  camTargetLift: [0, 3, 0] as Vec3,
  /** Field of view in degrees for the chase branch of the page's flightPose. */
  fov: 60,
  /** First person, kept for the optional warp camera: the page's other branch. */
  fpLift: [0, 3.5, 2.5] as Vec3,
  fpAhead: 110,
  fpFov: 74,
  /** The control point before the first node, back along the first segment. */
  leadIn: 110,
  /** Catmull-Rom samples per spline segment. */
  sub: 20,
  /** The head's trail: this many segments, this many units apart. */
  headTrail: 13,
  headTrailStep: 5.5,
  /** Rings and rails: how far ahead of the camera the tube draws. */
  tubeRange: 380,
  tubeRangeLow: 240,
  ringSegments: 16,
  ringSegmentsLow: 10,
  /** The build front ring, slightly wider than the tube. */
  frontScale: 1.15,
  /** The billboard mascot at the route end: one cell is this many world units. */
  mascotCell: 5,
  /** Fog during the flight, in world units (the page's updateCamera). */
  fogNear: 110,
  fogFar: 620,
  fogFarLow: 480,
  /** Anything closer than this is behind the camera. */
  near: 3,
} as const;

/** Catmull-Rom through four control points, the page's catmull(). */
function catmull(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  t: number,
): MutableVec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const at = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, i: 0 | 1 | 2): number =>
    0.5 *
    (2 * b[i] +
      (-a[i] + c[i]) * t +
      (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t2 +
      (-a[i] + 3 * b[i] - 3 * c[i] + d[i]) * t3);
  return [at(p0, p1, p2, p3, 0), at(p0, p1, p2, p3, 1), at(p0, p1, p2, p3, 2)];
}

/** The built route: a sampled spline with its arc-length table. */
export interface ChaseRoute {
  /** The sampled polyline, SUB samples per segment plus the end point. */
  readonly points: readonly MutableVec3[];
  /** Cumulative arc length at each sample; arcs[i] is the length up to points[i]. */
  readonly arcs: readonly number[];
  /** Total length. */
  readonly length: number;
  /** Arc length at each route node (the path neurons, then the mascot when it is on the route). */
  readonly nodeD: readonly number[];
  /** The route nodes themselves, in order. */
  readonly nodes: readonly Vec3[];
  /** Arc length at the input node. */
  readonly inputD: number;
  /** Arc length at the end of the spline (the mascot when it is on the route). */
  readonly endD: number;
  /** Unit tangent at the start and the end, for the straight extensions. */
  readonly t0: MutableVec3;
  readonly t1: MutableVec3;
}

/**
 * The page's buildRoute: a Catmull-Rom spline through the nodes, with a control point led in
 * before the first one so the camera starts inside a straight tunnel. `mascot` is the arrival
 * point; pass `toMascot: false` for a dead end, which stops at the last node.
 *
 * Fewer than two nodes cannot make a spline, so this throws a clear RangeError rather than
 * returning a route full of NaN (the documented failure path).
 */
export function buildRoute(
  nodes: readonly Vec3[],
  opts: { toMascot: boolean; mascot: Vec3 },
): ChaseRoute {
  if (nodes.length < 2) {
    throw new RangeError(
      "the chase route needs at least two nodes: the input neuron and one more",
    );
  }
  const pts: MutableVec3[] = nodes.map((n) => [n[0], n[1], n[2]]);
  if (opts.toMascot) pts.push([opts.mascot[0], opts.mascot[1], opts.mascot[2]]);
  const d0 = vnorm(vsub(pts[1] as Vec3, pts[0] as Vec3));
  const ctrl: MutableVec3[] = [vsub(pts[0] as Vec3, vsc(d0, CHASE.leadIn))];
  for (const p of pts) ctrl.push(p);
  const n = ctrl.length;
  const P: MutableVec3[] = [];
  const C: number[] = [0];
  for (let i = 0; i < n - 1; i++) {
    const p0 =
      i > 0
        ? (ctrl[i - 1] as Vec3)
        : vsub(vsc(ctrl[0] as Vec3, 2), ctrl[1] as Vec3);
    const p3 =
      i + 2 < n
        ? (ctrl[i + 2] as Vec3)
        : vsub(vsc(ctrl[n - 1] as Vec3, 2), ctrl[n - 2] as Vec3);
    for (let k = 0; k < CHASE.sub; k++)
      P.push(
        catmull(p0, ctrl[i] as Vec3, ctrl[i + 1] as Vec3, p3, k / CHASE.sub),
      );
  }
  P.push([...(ctrl[n - 1] as Vec3)]);
  for (let i = 1; i < P.length; i++)
    C[i] = (C[i - 1] ?? 0) + vlen(vsub(P[i] as Vec3, P[i - 1] as Vec3));
  const nodeD: number[] = [];
  for (let i = 1; i < n; i++) nodeD.push(C[i * CHASE.sub] ?? 0);
  const L = C[C.length - 1] ?? 0;
  return {
    points: P,
    arcs: C,
    length: L,
    nodeD,
    nodes: pts.map((p) => [...p]),
    inputD: nodeD[0] ?? 0,
    endD: L,
    t0: vnorm(vsub(P[1] as Vec3, P[0] as Vec3)),
    t1: vnorm(vsub(P[P.length - 1] as Vec3, P[P.length - 2] as Vec3)),
  };
}

/**
 * The point at arc length `d` along the route, the page's routeAt. Before the start and past
 * the end the route continues straight along its end tangents. Writes into `out` when given.
 */
export function routeAt(
  R: ChaseRoute,
  d: number,
  out: MutableVec3 = [0, 0, 0],
): MutableVec3 {
  const P = R.points;
  const C = R.arcs;
  if (d <= 0) {
    const e = P[0] as Vec3;
    out[0] = e[0] + R.t0[0] * d;
    out[1] = e[1] + R.t0[1] * d;
    out[2] = e[2] + R.t0[2] * d;
    return out;
  }
  if (d >= R.length) {
    const e = P[P.length - 1] as Vec3;
    const x = d - R.length;
    out[0] = e[0] + R.t1[0] * x;
    out[1] = e[1] + R.t1[1] * x;
    out[2] = e[2] + R.t1[2] * x;
    return out;
  }
  let lo = 0;
  let hi = C.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((C[mid] ?? 0) <= d) lo = mid;
    else hi = mid;
  }
  const cLo = C[lo] ?? 0;
  const cHi = C[hi] ?? cLo;
  const f = (d - cLo) / Math.max(1e-6, cHi - cLo);
  const a = P[lo] as Vec3;
  const b = P[hi] as Vec3;
  out[0] = a[0] + (b[0] - a[0]) * f;
  out[1] = a[1] + (b[1] - a[1]) * f;
  out[2] = a[2] + (b[2] - a[2]) * f;
  return out;
}

/** A frame on the route: position, tangent and the normal plane, the page's routeFrame. */
export interface ChaseFrame {
  p: MutableVec3;
  t: MutableVec3;
  n: MutableVec3;
  b: MutableVec3;
}

const RA: MutableVec3 = [0, 0, 0];
const RB: MutableVec3 = [0, 0, 0];

/** The frame at arc length `d`, written into `out` (a fresh one when left out). */
export function routeFrame(
  R: ChaseRoute,
  d: number,
  out?: ChaseFrame,
): ChaseFrame {
  const f: ChaseFrame = out ?? {
    p: [0, 0, 0],
    t: [0, 0, 0],
    n: [0, 0, 0],
    b: [0, 0, 0],
  };
  routeAt(R, d, f.p);
  routeAt(R, d - 3, RA);
  routeAt(R, d + 3, RB);
  const t = vnorm(vsub(RB, RA));
  let n = vcross(t, [0, 1, 0]);
  if (vlen(n) < 0.05) n = vcross(t, [0, 0, 1]);
  n = vnorm(n);
  f.t = t;
  f.n = n;
  f.b = vcross(n, t);
  return f;
}

/** The camera pose for one moment of the flight, the page's flightPose. */
export interface ChasePose {
  pos: MutableVec3;
  target: MutableVec3;
  fov: number;
}

/**
 * The page's flightPose, the pure part: the chase branch trails the head by CHASE.camLag and
 * looks ahead of it; the first-person branch sits inside the route. The shake and the roll on
 * top of this are per-frame state, so they live in the painter, not here.
 */
export function flightPose(
  R: ChaseRoute,
  s: number,
  camera: "chase" | "first-person",
  out?: ChasePose,
): ChasePose {
  const pose: ChasePose = out ?? { pos: [0, 0, 0], target: [0, 0, 0], fov: 0 };
  if (camera === "chase") {
    pose.pos = vadd(routeAt(R, s - CHASE.camLag), CHASE.camLift);
    pose.target = vadd(routeAt(R, s + CHASE.camAhead), CHASE.camTargetLift);
    pose.fov = CHASE.fov;
  } else {
    pose.pos = vadd(routeAt(R, s), CHASE.fpLift);
    pose.target = routeAt(R, s + CHASE.fpAhead);
    pose.fov = CHASE.fpFov;
  }
  return pose;
}

/**
 * The pull-back's rest framing (P1-103, option 2 of D-088): where the chase camera comes to
 * rest when the view pulls out, in the tunnel's own world. The page pulls its one camera all
 * the way back to overviewPose (T:1141-1148); the real game's overview is a second canvas, so
 * the tunnel only needs a rest pose that reads as the same move, built from the page's own
 * overview numbers: the base viewing distance D_o = 600 (T:747), the overview field of view
 * FOV_O = 50 (T:747) and the fog pads of updateCamera at blend 0 (T:1232). The camera sits
 * level, on the route axis, PULL_BACK.distance behind the route end, looking at the point the
 * arrival happened at.
 */
export const PULL_BACK = {
  /** How far the camera retreats, in world units (the page's base D_o, T:747). */
  distance: 600,
  /** The rest field of view in degrees (the page's FOV_O). */
  fov: 50,
  /** Fog pads at rest, added to the distance (the page's updateCamera at blend 0, T:1232). */
  fogNearPad: 250,
  fogFarPad: 900,
} as const;

/**
 * The pull-back's rest pose for one route: level, on the route axis, PULL_BACK.distance
 * behind the route end, looking at the end point. Straight back along the end tangent,
 * levelled — the page's overview is level too, its pitch drifting a tenth of a radian at
 * most (T:1846). A vertical tangent falls back to the growth axis, so the pose never
 * degenerates into a NaN.
 */
export function overviewFraming(R: ChaseRoute, out?: ChasePose): ChasePose {
  const pose = out ?? { pos: [0, 0, 0], target: [0, 0, 0], fov: 0 };
  const end = routeAt(R, R.length);
  const back = vnorm([-R.t1[0], 0, -R.t1[2]], [-1, 0, 0]);
  pose.pos = vadd(end, vsc(back, PULL_BACK.distance));
  pose.target = [end[0], end[1], end[2]];
  pose.fov = PULL_BACK.fov;
  return pose;
}

/**
 * The page's camera blend (T:1228-1229): the position lerps linearly in the blend, the
 * target by easeSine(blend) and the field of view linearly, from the rest pose at blend 0
 * to the flight pose at blend 1. The up endpoints coincide here — the page's flightPose
 * returns the world up (T:1217) and the rest framing is level — so the page's up blend is
 * the identity this pose keeps, and setCam derives the same up from it. Writes into `out`
 * when given; out-of-range blends clamp, so a frame never overshoots either pose.
 */
export function pullBackPose(
  flight: ChasePose,
  rest: ChasePose,
  blend: number,
  out?: ChasePose,
): ChasePose {
  const b = Math.max(0, Math.min(1, blend));
  const pose = out ?? { pos: [0, 0, 0], target: [0, 0, 0], fov: 0 };
  pose.pos = vlerp(rest.pos, flight.pos, b);
  pose.target = vlerp(rest.target, flight.target, easeSine(b));
  pose.fov = rest.fov + (flight.fov - rest.fov) * b;
  return pose;
}

/**
 * The fog along the same blend (T:1232): the flight window at blend 1 — exactly the fog
 * this replaces — and the rest distance plus the page's pads at blend 0. `low` keeps the
 * low quality's shorter flight far plane.
 */
export function pullBackFog(
  blend: number,
  low: boolean,
): { near: number; far: number } {
  const b = Math.max(0, Math.min(1, blend));
  const restNear = PULL_BACK.distance + PULL_BACK.fogNearPad;
  const restFar = PULL_BACK.distance + PULL_BACK.fogFarPad;
  const flightFar = low ? CHASE.fogFarLow : CHASE.fogFar;
  return {
    near: restNear + (CHASE.fogNear - restNear) * b,
    far: restFar + (flightFar - restFar) * b,
  };
}

/** A placed camera: the page's setCam, resolved from a pose. */
export interface ChaseCamera {
  p: MutableVec3;
  /** Right, up and forward axes. */
  r: MutableVec3;
  u: MutableVec3;
  f: MutableVec3;
  /** Focal length in pixels, from the field of view and the screen's short side. */
  F: number;
  /** The projection centre. */
  ox: number;
  oy: number;
}

/** The page's setCam: a look-at camera with an optional roll, from a pose and a canvas size. */
export function chaseCamera(
  pose: ChasePose,
  width: number,
  height: number,
  roll = 0,
  out?: ChaseCamera,
): ChaseCamera {
  const cam: ChaseCamera = out ?? {
    p: [0, 0, 0],
    r: [0, 0, 0],
    u: [0, 0, 0],
    f: [0, 0, 0],
    F: 0,
    ox: 0,
    oy: 0,
  };
  const f = vnorm(vsub(pose.target, pose.pos), [1, 0, 0]);
  let r = vcross(f, [0, 1, 0]);
  if (vlen(r) < 1e-3)
    r = vcross(f, Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]);
  r = vnorm(r);
  const u = vcross(r, f);
  if (roll) {
    r = rotAround(r, f, roll);
    cam.u = rotAround(u, f, roll);
  } else {
    cam.u = u;
  }
  cam.p = [...pose.pos];
  cam.r = r;
  cam.f = f;
  const minD = Math.max(1, Math.min(width, height));
  cam.F = minD / 2 / Math.tan((pose.fov * Math.PI) / 360);
  cam.ox = width / 2;
  cam.oy = height / 2;
  return cam;
}

/** Rotate `v` around the unit axis `k` by `a` radians, the page's rotAround. */
export function rotAround(v: Vec3, k: Vec3, a: number): MutableVec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const kv = vcross(k, v);
  const d = vdot(k, v) * (1 - c);
  return [
    v[0] * c + kv[0] * s + k[0] * d,
    v[1] * c + kv[1] * s + k[1] * d,
    v[2] * c + kv[2] * s + k[2] * d,
  ];
}

/** Where a world point lands on the canvas, the page's tc. `ok` is false when it is behind. */
export interface Projected {
  x: number;
  y: number;
  z: number;
  ok: boolean;
}

/** Project one world point through the chase camera. Writes into `out` when given. */
export function projectPoint(
  cam: ChaseCamera,
  p: Vec3,
  out: Projected = { x: 0, y: 0, z: 0, ok: false },
): Projected {
  const dx = p[0] - cam.p[0];
  const dy = p[1] - cam.p[1];
  const dz = p[2] - cam.p[2];
  const cz = dx * cam.f[0] + dy * cam.f[1] + dz * cam.f[2];
  out.z = cz;
  if (cz > CHASE.near) {
    const cx = dx * cam.r[0] + dy * cam.r[1] + dz * cam.r[2];
    const cy = dx * cam.u[0] + dy * cam.u[1] + dz * cam.u[2];
    out.x = cam.ox + (cx * cam.F) / cz;
    out.y = cam.oy - (cy * cam.F) / cz;
    out.ok = true;
  } else {
    out.ok = false;
  }
  return out;
}

/** The page's fogAt for the flight: 1 near the camera, fading to 0 at the far plane. */
export function fogAt(z: number, near: number, far: number): number {
  return Math.max(0, Math.min(1, 1 - (z - near) / (far - near)));
}
