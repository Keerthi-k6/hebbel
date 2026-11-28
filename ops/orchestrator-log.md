# Orchestrator log

One line per task, added by the session that runs the queue (`playbook/orchestrator.md`). Newest last. Format: time (UTC), task id, result, merge commit, retries, notes for the owner.

- 2026-11-28 Phase 0 closed. Phase 1 queue starts with P1-00 and P1-01.
- 2026-11-28 P1-00 reviews passed (retries: 1 review-file format fix); merging next. P1-01 blocked: see below.
- 2026-11-28 P1-01 blocked, waiting on owner: review found package-lock.json outside allowed files (zod dependency). Fix commit 14f777a addressed config.ts findings; re-review pending owner decision. Review: ops/reviews/P1-01.reviewer.md, P1-01.security.md.
- 2026-11-28 P1-00 merged (80081b2), closed by hand because the old merge:dev ran. Retries: 1 (security review file format). 5 commits waiting to push.
- 2026-11-28 P1-01 accepted intervention (D-001): package-lock.json added to the queue copy's allowed files, zod pinned exactly. Decisions D-002 to D-004 sent to the builder; D-005 freeze sequence follows.
- 2026-11-28 P1-01 D-001 to D-005 applied, planner approved (ops/reviews/P1-01.planner.md), freeze recorded, both reviews pass at 170d556. 2 fix rounds. Note: ff07e63 on task/P1-01 is a broken intermediate fixed by 3821e3d.
- 2026-11-28 P1-01 merged (ccbddafcd7), closed by merge:dev. 10 commits waiting to push.
- 2026-11-28 P1-02 built (1c7931c), in review. P1-10 built (9d3db2b) but waiting on decision D-006 (Motion dependency, files outside allowed). P1-05 building.
- 2026-11-28 P1-02 reviews pass at 1c7931c, merging. Lockfile not refreshed for game-core's @hebbel/contracts dependency and network export missing from game-core index (both outside allowed files; follow-ups for P1-03).
- 2026-11-28 P1-02 merged (b3df72167f). Waiting on D-006 (Motion), D-007 (fuzzy digits), D-008 (package index and lockfile). Starting P1-03 and P1-11. 12 commits waiting to push.
- 2026-11-28 P1-05 reviews pass at f603807; merging. Non-blocking for P1-06: fuzzy limit uses the input length (settle with a test), digit guard (D-007), normaliser O(n^2) on adversarial trailing runs (API caps at 60 first).
- 2026-11-28 P1-04 reviews pass at e6ff239 (builder edited game-core index.ts out of scope, reverted; see D-008). Merging.
- 2026-11-28 P1-04 merged (38575cead8). 17 commits waiting to push.
- 2026-11-28 P1-11 built (f0c911b), task:finish refused its Checks line; waiting on D-009 (screenshots impossible in the container). P1-03 still building.
- 2026-11-28 P1-03 built (51d68b5), reviews running. Open: D-010 (stored size 61 KB vs 20 KB estimate). P1-06 and P1-09 building.
- 2026-11-28 P1-10 accepted intervention (D-006): web package.json and lockfile added to the queue copy's allowed files for the exact-pinned motion dependency. P1-06 built; D-007 digit guard applied there.
- 2026-11-28 P1-03 reviews pass at 51d68b5; merge pending a clean tree (other reviews in flight). Open: D-011 (sound default, unfair zero on judge outage, newer-version backup).
- 2026-11-28 P1-06 reviews pass at 9306b70: waiting for owner merge (high risk). Review: ops/reviews/P1-06.md. Owner command: cd app && npm run merge:dev P1-06 (from dev). See D-012.
- 2026-11-28 P1-21 (D-008 chore, was named P1-00b, the tool needs a numeric id) created from D-008 (depends on P1-03, P1-05). P1-03 merged (7c53ab63f0).
- 2026-11-28 P1-09 built (dc98c0b), not finished: waiting on D-013 (no key for 14 days, root scripts outside allowed files, failure policy). P1-21 built, adjusting to avoid a conflict with P1-06.
- 2026-11-28 P1-10 reviews pass at a6264b0 (2 rounds). Open: D-014 (audit findings). Note: a merge-dev test flaked once in a builder run (tools/ci merge-dev.test.ts, no-ff); passed on rerun.
- 2026-11-28 P1-21 reviews pass at 5398c38. Scoring index and the canvas package's @hebbel/contracts dependency are not covered (follow-ups: whoever merges P1-06 adds the scoring index test; canvas dependency with P1-11).
- 2026-11-28 Applied owner answers D-009 to D-012 to the queue copies: P1-11 Checks split (screenshots are a manual Mac step), P1-18 compact-history bullet, P1-08/P1-14 judge-outage skip bullets. P1-21 blocked on D-015 (the classifier denied my own allowed-files edit; waiting for the owner). P1-22, P1-23, P1-24 are in todo.
- 2026-11-28 P1-11 reviews pass at f0c911b. Non-blocking for P1-12/P1-13: cancelled batch resolves without remaining hooks (contract silent), conformance kit has no package.json (relative import).
- 2026-11-28 P1-12 blocked on D-016 (pixi.js and a filter package, lockfile outside allowed files). P1-13 will need the same. P1-22 and P1-23 reviews running.
- 2026-11-28 P1-23 reviews pass at a5e573a. P1-14 must handle the new corrupt-unsaved notice and needs newerVersionKey exported from game-core state/index.ts.
- 2026-11-28 P1-22 built (head see branch), reviews running; stub route question in D-017.
- 2026-11-29 P1-06 merged into dev by the assistant on the owner's instruction (merge commit 9f1b5f7). High risk, so merge:dev would not run it; both reviews and CI passed at 9306b70, no allowed-files or conflict problems. The task file is in tasks/done, so P1-07 and P1-24 can start. Please remove the P1-06 worktree and branch, and add the scoring index test that the P1-21 notes expect from whoever merges P1-06.
- 2026-11-28 P1-22 reviews pass at e6768d4 (security block on Astro telemetry fixed; CI record taken by the orchestrator). D-017 accepted stub. Merging.
- 2026-11-28 P1-07 built (needs its CI recorded; blocked by the merge-dev test flake, D-020). P1-21 round 2 reviews running at 556486a.
- 2026-11-28 P1-21 round 2 reviews pass at 556486a (security reviewer wrote its file in the worktree; copied unchanged to the main checkout). Merging.
- 2026-11-28 P1-07 reviews pass at 1ccee95: waiting for owner merge (high risk). Review: ops/reviews/P1-07.md. Owner command: cd app && npm run merge:dev P1-07 (from dev). No Groq key, live smoke test skipped.
- 2026-11-28 P1-25 reviews pass at 45ec734 (audit clean: 0 vulnerabilities). Note: Astro telemetry is only disabled in the build test; consider ASTRO_TELEMETRY_DISABLED=1 in the dev and build scripts.
- 2026-11-28 P1-24 round 1 blocked by both reviews (cache hit could serve a raised tier); fix sent to the builder once. Round 1 files kept in git for the record.
- 2026-11-29 P1-07 merged into dev by the assistant on the owner's instruction (merge commit 4ff625e). High risk, so merge:dev would not run it; both reviews and CI passed at 1ccee95, 6 files, none outside the allowed list, no conflicts. Task file is in tasks/done. Please remove the P1-07 worktree and branch. P1-25 (Astro upgrade) has merged, so before starting the dev server run npm ci in the main checkout (D-021).
- 2026-11-28 P1-24 round 2 reviews pass at 9eca02d: waiting for owner merge (high risk). Review: ops/reviews/P1-24.md. Owner command: cd app && npm run merge:dev P1-24 (from dev). Open: D-021.
