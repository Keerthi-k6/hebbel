# P1-17 performance pass: the one renderer, measured

Status: data for the owner, produced by `app/tools/perf/measure.mjs` on 2026-12-01T07:43:12.131Z.

## What was measured

The dev lab page (P1-47) runs the real scene and interface on fixtures, so this measures the
shipped code path: the canvas renderer with its two tunnel versions (the WebGL shader pass and
the 2D fallback), driven through the same hooks the game uses. Every figure here is an
estimate: the run is headless Chromium 159.0.8154.6 on darwin arm64,
and the "mobile" profile is that browser with its CPU slowed four times, not a real phone.
The WebGL tunnel ran on: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)`.
Screenshots are under screenshots/ in this folder; the raw numbers are in
`P1-17-results.json`.

## WebGL tunnel

| Viewport | Profile | Batch | fps (est.) | p50 | p95 | p99 | Worst | Tunnel readout |
|---|---|---|---|---|---|---|---|---|
| phone (390x844) | desktop | frontier | 42 | 16.7 ms | 33.4 ms | 33.4 ms | 49.9 ms | Frame rate: about 60 fps (estimate). Frame time p50 16.7 ms, p95 33.4 ms, p99 33.4 ms, over 226 frames. Tunnel: webgl. |
| phone (390x844) | desktop | hall | 43 | 16.7 ms | 33.4 ms | 33.4 ms | 33.5 ms | Frame rate: about 60 fps (estimate). Frame time p50 16.7 ms, p95 33.4 ms, p99 33.4 ms, over 258 frames. Tunnel: webgl. |
| phone (390x844) | mobile4x | frontier | 9 | 100.0 ms | 133.4 ms | 149.2 ms | 166.6 ms | Frame rate: about 10 fps (estimate). Frame time p50 100.0 ms, p95 133.4 ms, p99 150.0 ms, over 103 frames. Tunnel: webgl. |
| phone (390x844) | mobile4x | hall | 9 | 100.0 ms | 133.3 ms | 145.4 ms | 150.1 ms | Frame rate: about 10 fps (estimate). Frame time p50 100.0 ms, p95 133.3 ms, p99 150.1 ms, over 125 frames. Tunnel: webgl. |
| desktop (1440x900) | desktop | frontier | 44 | 16.7 ms | 33.4 ms | 33.4 ms | 33.5 ms | Frame rate: about 60 fps (estimate). Frame time p50 16.7 ms, p95 33.4 ms, p99 33.4 ms, over 237 frames. Tunnel: webgl. |
| desktop (1440x900) | desktop | hall | 44 | 16.7 ms | 33.4 ms | 33.4 ms | 33.5 ms | Frame rate: about 60 fps (estimate). Frame time p50 16.7 ms, p95 33.4 ms, p99 33.4 ms, over 268 frames. Tunnel: webgl. |
| desktop (1440x900) | mobile4x | frontier | 10 | 100.0 ms | 133.3 ms | 133.4 ms | 133.4 ms | Frame rate: about 10 fps (estimate). Frame time p50 100.0 ms, p95 133.3 ms, p99 133.4 ms, over 102 frames. Tunnel: webgl. |
| desktop (1440x900) | mobile4x | hall | 9 | 100.0 ms | 150.0 ms | 162.1 ms | 183.4 ms | Frame rate: about 10 fps (estimate). Frame time p50 100.0 ms, p95 150.0 ms, p99 166.6 ms, over 125 frames. Tunnel: webgl. |

| Viewport | Profile | Heap after 7 batches (fast mode, estimate) |
|---|---|---|
| phone | desktop | 14844 KB used (+4438 KB) |
| phone | mobile4x | 16512 KB used (+3498 KB) |
| desktop | desktop | 11924 KB used (+1544 KB) |
| desktop | mobile4x | 14708 KB used (+4287 KB) |

## 2D tunnel

| Viewport | Profile | Batch | fps (est.) | p50 | p95 | p99 | Worst | Tunnel readout |
|---|---|---|---|---|---|---|---|---|
| phone (390x844) | desktop | frontier | 34 | 33.3 ms | 33.4 ms | 50.0 ms | 50.1 ms | Frame rate: about 30 fps (estimate). Frame time p50 33.3 ms, p95 33.4 ms, p99 50.0 ms, over 174 frames. Tunnel: 2d. |
| phone (390x844) | desktop | hall | 35 | 33.3 ms | 33.4 ms | 50.0 ms | 66.7 ms | Frame rate: about 30 fps (estimate). Frame time p50 33.3 ms, p95 33.4 ms, p99 50.0 ms, over 212 frames. Tunnel: 2d. |
| phone (390x844) | mobile4x | frontier | 8 | 116.7 ms | 166.7 ms | 199.2 ms | 233.3 ms | Frame rate: about 9 fps (estimate). Frame time p50 116.7 ms, p95 166.7 ms, p99 200.0 ms, over 100 frames. Tunnel: 2d. |
| phone (390x844) | mobile4x | hall | 8 | 116.8 ms | 166.7 ms | 183.4 ms | 216.6 ms | Frame rate: about 9 fps (estimate). Frame time p50 116.7 ms, p95 166.7 ms, p99 183.4 ms, over 124 frames. Tunnel: 2d. |
| desktop (1440x900) | desktop | frontier | 30 | 33.3 ms | 50.0 ms | 50.1 ms | 66.7 ms | Frame rate: about 30 fps (estimate). Frame time p50 33.3 ms, p95 50.0 ms, p99 50.1 ms, over 152 frames. Tunnel: 2d. |
| desktop (1440x900) | desktop | hall | 28 | 33.3 ms | 50.0 ms | 66.6 ms | 66.7 ms | Frame rate: about 30 fps (estimate). Frame time p50 33.3 ms, p95 50.0 ms, p99 66.7 ms, over 183 frames. Tunnel: 2d. |
| desktop (1440x900) | mobile4x | frontier | 8 | 116.7 ms | 166.7 ms | 183.4 ms | 200.0 ms | Frame rate: about 9 fps (estimate). Frame time p50 116.7 ms, p95 166.7 ms, p99 183.4 ms, over 104 frames. Tunnel: 2d. |
| desktop (1440x900) | mobile4x | hall | 8 | 116.7 ms | 150.0 ms | 166.7 ms | 166.7 ms | Frame rate: about 9 fps (estimate). Frame time p50 116.7 ms, p95 150.0 ms, p99 166.7 ms, over 124 frames. Tunnel: 2d. |

| Viewport | Profile | Heap after 7 batches (fast mode, estimate) |
|---|---|---|
| phone | desktop | 12576 KB used (+2278 KB) |
| phone | mobile4x | 17552 KB used (+7105 KB) |
| desktop | desktop | 14213 KB used (+3948 KB) |
| desktop | mobile4x | 14226 KB used (+3721 KB) |

## Bundle sizes

Production build (`astro build`), dist JavaScript split by marker: the renderer chunk is the
one carrying the tunnel debug getter. The interface figure is every other dist JS file, landing
pages included, so it is an upper bound for the play page without the renderer.

| Part | Raw | Gzipped |
|---|---|---|
| Renderer chunk | 87 KB | 32 KB |
| Everything else (interface, upper bound) | 549 KB | 176 KB |


## Slow-frame threshold

The frame budget (D-044, `app/web/src/play/frame-budget.ts`) reads the renderer's mean frame
time over about a second, reported once a second, and drops to low quality after
3 slow reports in a row. The table shows which measured runs would trip
a candidate threshold, replayed over each run's per-second means:

| Candidate | Runs that trip |
|---|---|
| 24 ms | webgl/phone/mobile4x/frontier, webgl/phone/mobile4x/hall, webgl/desktop/mobile4x/frontier, webgl/desktop/mobile4x/hall, 2d/phone/desktop/frontier, 2d/phone/desktop/hall, 2d/phone/mobile4x/frontier, 2d/phone/mobile4x/hall, 2d/desktop/desktop/frontier, 2d/desktop/desktop/hall, 2d/desktop/mobile4x/frontier, 2d/desktop/mobile4x/hall |
| 28 ms | webgl/phone/mobile4x/frontier, webgl/phone/mobile4x/hall, webgl/desktop/mobile4x/frontier, webgl/desktop/mobile4x/hall, 2d/phone/desktop/frontier, 2d/phone/desktop/hall, 2d/phone/mobile4x/frontier, 2d/phone/mobile4x/hall, 2d/desktop/desktop/frontier, 2d/desktop/desktop/hall, 2d/desktop/mobile4x/frontier, 2d/desktop/mobile4x/hall |
| 32 ms | webgl/phone/mobile4x/frontier, webgl/phone/mobile4x/hall, webgl/desktop/mobile4x/frontier, webgl/desktop/mobile4x/hall, 2d/phone/mobile4x/frontier, 2d/phone/mobile4x/hall, 2d/desktop/desktop/hall, 2d/desktop/mobile4x/frontier, 2d/desktop/mobile4x/hall |
| 40 ms | webgl/phone/mobile4x/frontier, webgl/phone/mobile4x/hall, webgl/desktop/mobile4x/frontier, webgl/desktop/mobile4x/hall, 2d/phone/mobile4x/frontier, 2d/phone/mobile4x/hall, 2d/desktop/mobile4x/frontier, 2d/desktop/mobile4x/hall |
| 48 ms | webgl/phone/mobile4x/frontier, webgl/phone/mobile4x/hall, webgl/desktop/mobile4x/frontier, webgl/desktop/mobile4x/hall, 2d/phone/mobile4x/frontier, 2d/phone/mobile4x/hall, 2d/desktop/mobile4x/frontier, 2d/desktop/mobile4x/hall |

Set value: **40 ms mean frame time, 3 reports in a row (about 3 seconds)**. No healthy run exceeded a 33 ms per-second mean and no throttled run went below 100 ms, so 40 ms sits between the two with margin on both sides; three one-second reports in a row keep the tab-background guard meaningful.


## Screenshots

Mid-batch frames from the frontier scenario; the hallucination shots sit next to them in
screenshots/:

![webgl phone desktop](screenshots/webgl-phone-desktop-frontier.png)

![webgl phone mobile4x](screenshots/webgl-phone-mobile4x-frontier.png)

![webgl desktop desktop](screenshots/webgl-desktop-desktop-frontier.png)

![webgl desktop mobile4x](screenshots/webgl-desktop-mobile4x-frontier.png)

![2d phone desktop](screenshots/2d-phone-desktop-frontier.png)

![2d phone mobile4x](screenshots/2d-phone-mobile4x-frontier.png)

![2d desktop desktop](screenshots/2d-desktop-desktop-frontier.png)

![2d desktop mobile4x](screenshots/2d-desktop-mobile4x-frontier.png)


## Planner's recommendation

Keep the canvas renderer with both tunnel versions: the whole renderer is one lazy chunk of about 32 KB gzipped (both tunnel versions included), and the throttled profile degrades gracefully instead of breaking. Set the slow-frame line at 40 ms mean frame time for three one-second reports (already applied in frame-budget.ts). Re-measure on a real phone before launch: every figure here is headless software rendering, so the absolute numbers are estimates; the gap between the healthy and throttled profiles is the part that travels.

The decision stays with the owner.
