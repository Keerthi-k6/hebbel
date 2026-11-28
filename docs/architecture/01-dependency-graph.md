# Dependency graph and order of work

Status: draft, 28 November 2026. Task files are in `tasks/`.

```mermaid
flowchart TD
  P001["P0-01 owner decisions (L0)"] --> P002["P0-02 workspace scaffold"]
  P002 --> P003["P0-03 CLAUDE.md"]
  P002 --> P004["P0-04 guard hooks and kill switch"]
  P002 --> P007["P0-07 local CI and secret scan"]
  P003 --> P005["P0-05 agent definitions"]
  P004 --> P005
  P002 --> P006["P0-06 task queue and audit log"]
  P005 --> P008["P0-08 review flow"]
  P006 --> P008
  P007 --> P008
  P003 --> P009["P0-09 playbook skeleton"]
  P004 --> P011["P0-11 dev container"]
  P002 --> P011
  P011 --> P012["P0-12 security toolkit"]
  P008 --> P010["P0-10 dry runs and exit test"]
  P009 --> P010
  P011 --> P010
  P012 --> P010

  P010 --> P101["P1-01 contracts package (freeze)"]
  P101 --> P102["P1-02 network model"]
  P101 --> P105["P1-05 normalise and match"]
  P101 --> P110["P1-10 UI shell"]
  P101 --> P111["P1-11 canvas renderer"]
  P101 --> P109["P1-09 content tools and seed"]
  P101 --> P115["P1-15 golden set and eval"]
  P102 --> P103["P1-03 round and state"]
  P102 --> P104["P1-04 share and challenge"]
  P105 --> P106["P1-06 judge chain and policy"]
  P106 --> P107["P1-07 judge providers"]
  P106 --> P108["P1-08 API worker"]
  P102 --> P112["P1-12 pixi renderer"]
  P102 --> P113["P1-13 three renderer"]
  P111 --> P112
  P111 --> P113
  P103 --> P114["P1-14 web app integration"]
  P104 --> P114
  P108 --> P114
  P110 --> P114
  P111 --> P114
  P107 --> P115
  P114 --> P116["P1-16 end-to-end tests"]
  P112 --> P117["P1-17 performance pass"]
  P113 --> P117
  P114 --> P117
  P110 --> P119["P1-19 SEO baseline"]
  P114 --> P119
  P114 --> P120["P1-20 prototype security audit"]
  P116 --> P120
  P012 --> P120
  P119 --> P118
  P120 --> P118
  P115 --> P118["P1-18 Phase 1 exit review"]
  P116 --> P118
  P117 --> P118
```

## Order and parallel lanes

1. Phase 0 runs mostly in sequence because each piece guards the next. P0-01 is the owner's (answers to Q1 to Q3 in `05-questions-for-owner.md`). P0-03, P0-04, P0-06 and P0-07 can run in parallel after the scaffold.
2. P1-01 (contracts) runs alone and is frozen before anything else in Phase 1 starts.
3. Then up to six lanes in parallel: game core (P1-02, then P1-03 and P1-04), scoring (P1-05, P1-06, P1-07), content (P1-09), interface (P1-10), canvas renderer (P1-11, then P1-12 and P1-13), evaluation (P1-15).
4. The API (P1-08) waits for scoring only; it uses a fixture day until the seed days are approved. Integration (P1-14) waits for game core, API, interface and the canvas renderer. The 14 seed days (P1-09) are needed for the Phase 1 exit, not for integration.
5. End-to-end tests, the SEO baseline (P1-19), the performance pass and the prototype security audit (P1-20) come before the exit review.

## Critical path (estimate)

P0-01, P0-02, P0-04, P0-11, P0-12, P0-10, P1-01, P1-05, P1-06, P1-08, P1-14, P1-16, P1-18. Everything else runs beside it. The owner's answers to Q1 to Q3 and the review sessions are the likely bottlenecks, not the building.
