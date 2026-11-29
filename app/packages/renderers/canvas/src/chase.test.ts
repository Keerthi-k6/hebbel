import { describe, expect, it } from "vitest";
import {
  buildRoute,
  CHASE,
  chaseCamera,
  flightPose,
  projectPoint,
  routeAt,
  type Vec3,
} from "./chase";

/**
 * The port's regression pins (D-068). The route maths is deterministic: no randomness enters
 * it anywhere, so a fixed node list must give exactly these numbers every run. The pinned
 * values were computed by the ported code itself; the point is that they never drift.
 * Tolerance: 1e-6 (toBeCloseTo's default digits), the port's exactness as an estimate.
 */

// A five-layer route in the page's world units: one layer gap is 135, the mascot 135 past
// the output, the neurons scattered on their circles like the real layout.
const NODES: readonly Vec3[] = [
  [-300, 0, 0],
  [-165, 80, 40],
  [-30, -60, -30],
  [105, 50, 20],
  [240, -30, 10],
];
const MASCOT: Vec3 = [375, 0, 0];

const route = buildRoute(NODES, { toMascot: true, mascot: MASCOT });

describe("buildRoute", () => {
  it("pins the route length and the node distances", () => {
    expect(route.length).toBeCloseTo(975.310176, 6);
    expect(route.inputD).toBeCloseTo(110, 6);
    expect(route.nodeD).toHaveLength(6);
    expect(route.nodeD[0] ?? 0).toBeCloseTo(110, 6);
    expect(route.nodeD[5] ?? 0).toBeCloseTo(975.310176, 6);
    // The spline ends exactly at the mascot.
    const end = routeAt(route, route.length);
    expect(end[0]).toBeCloseTo(375, 6);
    expect(end[1]).toBeCloseTo(0, 6);
    expect(end[2]).toBeCloseTo(0, 6);
  });

  it("gives the same outputs twice for the same inputs", () => {
    const again = buildRoute(NODES, { toMascot: true, mascot: MASCOT });
    expect(again.points).toEqual(route.points);
    expect(again.arcs).toEqual(route.arcs);
    expect(again.nodeD).toEqual(route.nodeD);
    expect(again.t0).toEqual(route.t0);
    expect(again.t1).toEqual(route.t1);
  });

  it("throws a clear error for an empty or single-node path, never NaN (failure path)", () => {
    expect(() => buildRoute([], { toMascot: true, mascot: MASCOT })).toThrow(
      RangeError,
    );
    expect(() =>
      buildRoute([NODES[0] as Vec3], { toMascot: true, mascot: MASCOT }),
    ).toThrow(/at least two nodes/);
    // A dead-end route just stops at the last node, still a valid spline.
    const dead = buildRoute(NODES, { toMascot: false, mascot: MASCOT });
    expect(dead.nodeD).toHaveLength(5);
    expect(dead.length).toBeCloseTo(835.224537, 6);
  });
});

describe("routeAt", () => {
  it("pins five sampled points along the route", () => {
    const pins: [number, Vec3][] = [
      [0, [-391.699867, -54.340662, -27.170331]],
      [120, [-291.953961, 5.306581, 2.653291]],
      [300, [-145.601296, 69.193296, 34.641268]],
      [550, [19.881052, -29.481018, -17.727179]],
      [975.310176, [375, 0, 0]],
    ];
    for (const [d, want] of pins) {
      const p = routeAt(route, d);
      expect(p[0]).toBeCloseTo(want[0], 6);
      expect(p[1]).toBeCloseTo(want[1], 6);
      expect(p[2]).toBeCloseTo(want[2], 6);
    }
  });

  it("continues straight past the ends instead of returning NaN", () => {
    const before = routeAt(route, -50);
    const after = routeAt(route, route.length + 40);
    for (const p of [before, after])
      for (const v of p) expect(Number.isFinite(v)).toBe(true);
    expect(after[0]).toBeCloseTo(413.781162, 6);
    expect(after[1]).toBeCloseTo(9.368523, 6);
    expect(after[2]).toBeCloseTo(-2.872679, 6);
  });
});

describe("flightPose and the camera", () => {
  it("pins the chase camera position and target at five values of s", () => {
    const pins: [number, Vec3, Vec3][] = [
      [
        110,
        [-343.349028, -5.688313, -3.844156],
        [-273.911188, 22.449948, 9.724974],
      ],
      [
        250,
        [-234.631178, 72.586974, 35.293487],
        [-158.404644, 80.720327, 38.865965],
      ],
      [
        500,
        [-61.6452, -19.622755, -10.469657],
        [9.284401, -37.512853, -22.398456],
      ],
      [
        915.310176,
        [267.878467, -10.935153, 16.934928],
        [350.063434, -4.08499, 1.847153],
      ],
      [
        975.310176,
        [325.582686, 4.349824, 12.660542],
        [407.963987, 10.963245, -2.441777],
      ],
    ];
    for (const [s, wantPos, wantTarget] of pins) {
      const pose = flightPose(route, s, "chase");
      expect(pose.fov).toBe(60);
      expect(pose.pos[0]).toBeCloseTo(wantPos[0], 6);
      expect(pose.pos[1]).toBeCloseTo(wantPos[1], 6);
      expect(pose.pos[2]).toBeCloseTo(wantPos[2], 6);
      expect(pose.target[0]).toBeCloseTo(wantTarget[0], 6);
      expect(pose.target[1]).toBeCloseTo(wantTarget[1], 6);
      expect(pose.target[2]).toBeCloseTo(wantTarget[2], 6);
    }
  });

  it("keeps the page's chase constants: the 52 unit lag, the head trail, the tube range", () => {
    expect(CHASE.camLag).toBe(52);
    expect(CHASE.camLift).toEqual([0, 20, 9]);
    expect(CHASE.camAhead).toBe(34);
    expect(CHASE.camTargetLift).toEqual([0, 3, 0]);
    expect(CHASE.fov).toBe(60);
    expect(CHASE.leadIn).toBe(110);
    expect(CHASE.headTrail).toBe(13);
    expect(CHASE.headTrailStep).toBe(5.5);
    expect(CHASE.tubeRange).toBe(380);
    expect(CHASE.ringSegments).toBe(16);
    expect(CHASE.mascotCell).toBe(5);
  });

  it("places the camera and projects a world point with it", () => {
    const cam = chaseCamera(flightPose(route, 400, "chase"), 390, 844, 0.05);
    expect(cam.F).toBeCloseTo(337.749907, 6);
    expect(cam.ox).toBe(195);
    expect(cam.oy).toBe(422);
    const p = projectPoint(cam, [240, -30, 10]);
    expect(p.ok).toBe(true);
    expect(p.x).toBeCloseTo(507.199938, 6);
    expect(p.y).toBeCloseTo(162.337268, 6);
    expect(p.z).toBeCloseTo(234.512525, 6);
    // A point behind the camera is reported as such, never mirrored.
    const behind = projectPoint(cam, routeAt(route, 100));
    expect(behind.ok).toBe(false);
  });
});
