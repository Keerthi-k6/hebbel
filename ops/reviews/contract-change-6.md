# Contract change 6: an optional suggested answer on a no_signal reply (the "Did you mean" line)

- proposed by: planner, from the owner's brief copy (D-082 point 4) and the day order in D-087 (the suggestion line comes after the static demo build)
- contracts touched: `api` (`docs/architecture/contracts/api.ts`, `app/packages/contracts/src/api.ts`)
- decision: **approved** by the planner on 2026-12-01, on the basis of D-082 point 4 (the owner's brief row "Did you mean {suggestion}? · Send {suggestion} · Keep editing" is not built and needs the server to name a suggested answer) and D-087 (the order), under the D-066 standing permission, the same pattern as contract changes 4 and 5 (D-088). Task P1-105 applies it; it is high risk (a frozen contract), so the owner merges it. Two points are flagged for the owner in Alternative 1 and the planner's report: the suggestion distance and when the production judge path may set the field. Neither blocks this change; both are policy follow-ups that need no further contract change.

## The gap

The brief's status copy table has a row the game cannot serve (`ops/design-brief-v9.md`, "Suggested spelling, if the game offers one"): `Did you mean {suggestion}? · Send {suggestion} · Keep editing`. D-082 point 4 records it as a real gap: the server has no way to return a suggested answer, which is an API and contract change.

Today a `no_signal` reply carries only `attemptsLeft` and `reason`. When the player types a near-miss (`nevdia` for a listed `Nvidia`, the D-060 item 3 case), the server either scores it silently (the dev stub's loose typo match, local play only) or says nothing about what the player may have meant (the production path once the real judge is in). The client cannot fill the gap itself: the accepted answers never reach the browser (ADR-012), so the suggestion has to come from the server, and only as a listed answer's display form.

## Proposed change

The `no_signal` member of `AnswerResponse` gains one optional member:

```ts
z.strictObject({
  kind: z.literal("no_signal"),
  attemptsLeft: z.number().int().min(0).max(3),
  reason: z.enum([
    "unrecognised",
    "low_confidence",
    "judge_unavailable",
    "budget_exhausted",
  ]),
  /**
   * The display form of the closest listed answer for this prompt, offered as a
   * spelling correction. Plain text with no markup; the UI renders it as text only.
   * Set only on a counted no_signal (unrecognised or low_confidence) with attemptsLeft
   * above 0, and only when exactly one listed answer is closest under the typo rules in
   * force on the path that produced the reply. Never judge text, never player text, never
   * an answer from another prompt. Optional: a reply without it is conformant.
   */
  suggestion: z.string().min(1).max(MAX_ANSWER_LENGTH).optional(),
}),
```

The draft `docs/architecture/contracts/api.ts` gains the same member on its `no_signal` branch: `suggestion?: string`.

Semantics, which the server must follow and the tests may pin:

- The field appears only on `kind: "no_signal"` with a counted reason (`unrecognised` or `low_confidence`) and `attemptsLeft` above 0. Never on `judge_unavailable` or `budget_exhausted`: the judge never ran or was down, nothing was computed, and the outage path stays cheap (D-043). Never on `scored` or `locked`.
- The value is the display form of one accepted answer of the same prompt, chosen as the closest under the typo rules already in force on the path that produced the reply — the D-060 loose match (`matchTypoLoose` in `app/api/src/devstub.ts`): Damerau-Levenshtein, up to 2 edits for normalised answers of 5 or more characters, the D-007 digit guard, the closest answer wins, a tie between two different answers suggests nothing, and distance 0 never appears (that would have been an exact match). The helper reuses that machinery; it does not add a matching policy of its own.
- Never a new answer source (ADR-012): no judge free text, no player text, no answer from another prompt, nothing from `content/` the player could not already have typed. What reaches the browser is a bank display string the player could have typed.
- Plain text, no markup. The UI renders it as text only, never as HTML (the D-003 rule for `RarityReveal.top[].display` applies the same way).
- The suggestion is an offer, not a verdict. Sending it is a normal answer submission that the server scores as usual; it may even come back `no_signal`.
- Who sets it in this change: the Worker's reply projection on the dev-stub-enabled path (local play), and the static demo stand-in (the flagged demo, P1-84). The production judge path is untouched: the real judge is meant to resolve misspellings (D-060 item 3b) and its wiring is a follow-up to settle with the golden-set evaluation. The field being optional means a production reply that omits it is conformant, and wiring that path later needs no further contract change.

## Affected

- contracts: `app/packages/contracts/src/api.ts` (the `no_signal` member and its comment), `api.test.ts` (schema tests and a type-level test in the P1-101 style), the draft `docs/architecture/contracts/api.ts`, and one change-log line in `docs/architecture/contracts/README.md`.
- api: `app/api/src/devstub.ts` (the closest-answer helper beside `matchTypoLoose`, reusing its constants and rules) and `app/api/src/app.ts` (the counted `no_signal` reply, under the dev-stub flag only), with their tests.
- scoring: no file changes. `score-answer.ts`, the policy layer, the providers and the matcher thresholds are untouched, and the ADR-006 matcher order stands. The helper reuses the scoring package's exported `normalise`, `editDistance` and `digitsOf`.
- web: `app/web/src/game/session/controller.ts` and `types.ts` (carrying the suggestion onto the no_signal snapshot), `app/web/src/components/InputBar.tsx` and `app/web/src/play/PlayView.tsx` (the line and its two actions), `app/web/src/styles/game.css`, `app/web/src/copy-parity.test.ts` (the two deviation entries removed), and the static demo stand-in `app/web/src/game/api/static-demo.ts` once P1-84 has merged.

## Migration

Additive and optional. A reply without the field is conformant everywhere, and the client renders the "Did you mean" line only when the field is present; otherwise the miss line from D-082 point 3 stands alone. No stored data, no player state and no other message holds a suggestion. No version bump.

Because the schema is a strict object, a client built before this change would reject a reply that carries the field. That is safe here: the site and the Worker ship from one tree, the game has not launched, and the contracts package versions them together, so client and server land in the same release. The optionality is for the server's benefit (a path that cannot or may not suggest just omits it), not for old clients.

The copy parity test (`app/web/src/copy-parity.test.ts`) holds two allowlist entries for this line, "Did you mean" and "Keep editing", both carrying `SUGGESTION_REASON` (D-082 point 4). The task that lands the copy removes both entries; the parity test then checks the literal chunks ("Did you mean", "Send", "Keep editing") in `app/web/src`, and fails if the copy goes missing again.

## Alternative

1. A wider suggestion-only distance (for example up to 3 edits, or 2 edits for short answers too), so the line fires for answers the scoring matchers refuse. Consequence of the chosen rules: on the dev-stub path the loose match already scores close answers, so the suggestion there fires only for the remaining no_signal cases (scripted replies, bank `no_signal` entries, digit-guard and tie refusals); the line's main value is the production judge path once the real judge is in (the `nevdia` case: a typo the judge rejects comes back `low_confidence` with "Did you mean Nvidia?"). A wider distance would make the line show more often, at the price of a new matching policy. Not chosen; the owner can ask for it as a policy follow-up. It changes the helper's thresholds and tests only, no contract.
2. A separate reply kind, for example `suggest`. A new discriminant breaks the additive rule and every client must handle it. Not chosen.
3. Compute the suggestion in the browser. That sends the accepted list to the client, which ADR-012 forbids. Rejected.
4. A follow-up endpoint, or the suggestion on the error response. An extra round trip and the wrong shape: the suggestion belongs to the reply that already says "not on this list". Not chosen.

## Checks the P1-105 builder must do

Report these in the final message. Do not edit them; they are outside P1-105's allowed files.

- List every producer and consumer of the `no_signal` reply (`app/api/src/app.ts`, the static demo stand-in, the session controller, `InputBar`/`PlayView`, the api client tests) and confirm each still compiles and parses with the optional member added.
- Confirm `score-answer.ts`, the policy layer, the providers and the matcher thresholds are byte-for-byte unchanged on the task branch.
