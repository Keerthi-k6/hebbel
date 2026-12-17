---
id: P2-66
title: Send tap eaten on mobile: keep the input row layout-stable across submit, judging and no-signal
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 40
---

A bug fix from the owner's phone play. No contract change, no server work.

## Goal

On a phone, one tap on Send after a no-signal verdict sends the answer. Today the first tap is often lost and the player taps twice. After this task the Send button does not move between submit, judging, no-signal and retry, and the keyboard does not close and reopen around a verdict.

## Evidence (origin)

The owner plays the live site on a phone. After Send, during the judging phase, the mobile keyboard closes, `visualViewport` grows back, `watchLayout` republishes `--hb-vh`, the hero (`position: fixed`, `height: var(--hb-vh)`) resizes, and on the no-signal verdict the bar sits at a new anchor. In those frames the first tap lands on empty scene or on a moving button, so the owner taps Send a second time.

Reproduced on the live site (2026-12-18): the bar's Send bottom moves with the hero height (844 vs 470 during keyboard-open simulation), and the bar was seen unmounting during judging.

## What the planner found in the code

Read this before building. It changes the diagnosis, not the goal.

- `PlayView.tsx` renders `<PromptDock key={`${s.dayId}:${s.position}`} />` for `prompt`, `judging` and `no_signal` alike (the `inRound` test, near line 720; the render, near line 935). The key does not change between those three phases, so on this reading the `InputBar` does not unmount on judging. The owner's observation says it does. The two disagree, and the builder settles it first (step 1 below).
- `InputBar.tsx` sets `disabled={expired || busy}` on the text field. `busy` is true for `judging`. Disabling a focused input blurs it, and on iOS and Android a blur closes the keyboard. That is a likely cause of the viewport growing back, independent of any unmount.
- `layout.ts` ignores `interactive-widget=resizes-content` on iOS Safari: the keyboard drives the visual viewport height, `watchLayout` publishes `--hb-vh` and `--hb-vt` on every `visualViewport` resize and scroll, and `.hb-hero` (height `var(--hb-vh)`) with `.hb-dock` anchored to its bottom moves with it.

## Read first

- `app/web/src/components/InputBar.tsx` (the form: submit consumes the value, `canSubmit` gates on `busy`, the field has `disabled={expired || busy}`)
- `app/web/src/play/PlayView.tsx` (`PromptDock`, the `busy` line near 560, the `inRound` and render sites near 720 and 935, `applyPlaying`)
- `app/web/src/components/layout.ts` and its test (`watchLayout`, `publishViewport`, the viewport meta)
- `app/web/src/styles/game.css` (`.hb-hero`, `.hb-dock`, `.hb-inputbar`, `.hb-inputrow`, the `body.hb-playing` rules, the reduced-motion rules)
- `app/web/src/components/components.test.tsx` (the `InputBar` timer tests, as the pattern for new component tests)
- `docs/10-locked-theme.md` (copy style; the no-signal line stays as is)

## Design (decided here, so the builder does not guess)

1. **Prove the mount behaviour first.** Write a test that renders `PromptDock` (or `PlayView` with a fake view) through prompt, judging, no_signal, prompt and records whether the `InputBar` form element is the same DOM node throughout. If it is, the unmount in the owner's report is not in this code path: record what the test showed in the final message and go on with points 2 and 3, which fix the real cause. If it is not, find which branch unmounts it and remove that branch.
2. **Keep the field focused while busy.** Replace `disabled={expired || busy}` for the `busy` case with `readOnly` plus `aria-busy`, so the field keeps focus and the keyboard stays up through judging. `expired` stays `disabled` (time is up, the keyboard may close). The Send button stays `disabled` while busy, but it stays in the layout and keeps its box. A `readOnly` field must not accept typing (`onChange` unreachable) and the style must read as "checking", not as broken. The mash-guard (`canSubmit` with `busy`) is unchanged: a second Send during judging still does nothing.
3. **Fixed-height status line.** The `.hb-msg` line above the row changes from empty to "Checking answer…" to the no-signal text, and the suggestion block (`.hb-suggest`) adds rows under the form. Reserve the status line's height in CSS (a `min-height` of one line, two for the no-signal wrap) so the row does not jump when the text appears. The suggestion block sits below the row, so it grows downward only if the dock is top-anchored; if the dock is bottom-anchored it pushes the row up. The builder checks which, and where it moves the row, lays the suggestion out so the row does not move (for example, absolutely positioned above the row, inside the dock).
4. **Damp the viewport republish: optional, builder's call.** Only if steps 2 and 3 do not make the Send box stable in the manual phone check, add a short settle to `publishViewport` in `layout.ts` (hold a shrinking-to-growing change for one animation frame, or ignore changes smaller than a few pixels while an `onSettling` flag is set by `PlayView` around submit). The estimate for the hold is one frame to 150 ms. Keyboard open and close must still republish correctly; the existing `watchLayout` tests stay green, and a new test covers the damp. If it is not needed, leave `layout.ts` untouched and say so.
5. **Reduced motion.** Any transition added for the "checking" look is off under `prefers-reduced-motion` and under the site's reduce-effects switch (`view.reduceEffects`), as the existing shake is.

## Allowed files

- `app/web/src/components/InputBar.tsx`
- `app/web/src/components/components.test.tsx`
- `app/web/src/play/PlayView.tsx`
- `app/web/src/play/PlayView.test.tsx`
- `app/web/src/components/layout.ts` (only if step 4 is taken)
- `app/web/src/components/layout.test.ts` (only if step 4 is taken)
- `app/web/src/styles/game.css`

If a test file named here does not exist, create it next to the code it tests. If the fix needs any other file (the controller, the director, `tokens.css`, a contract), stop and say so.

## Acceptance criteria

- The `InputBar` stays mounted across submit, judging, no_signal and retry: a test holds a reference to the form node and proves it is the same node after each change.
- The text field is not `disabled` while judging (it is `readOnly` and `aria-busy`), so it keeps focus; a test proves `document.activeElement` is still the field after the phase moves to judging. It is `disabled` again only when time has expired.
- The Send button's bounding box does not change between prompt, judging and no_signal when the viewport is unchanged. A test measures it where the test environment allows (jsdom has no layout, so the test asserts the structural cause instead: the status line reserves its height through a class or a style the test can read, and no branch removes the row). The manual check below covers the real box.
- The mash-guard retry flow is unchanged: Send is inert while busy, a second tap during judging sends nothing, and the no-signal retry still sends once per tap (existing tests stay green; one test added for the tap that follows a no-signal verdict).
- `prefers-reduced-motion` and reduce-effects are respected for anything new.
- Keyboard close and open are still republished: the existing `watchLayout` tests stay green. If step 4 is taken, a new test proves a real resize still lands after the settle.
- The no-signal copy ("no signal. try again" and the brief's miss line) is unchanged.
- `npm run ci` passes.
- Manual check, noted in the final message for the owner's audit entry (the builder cannot run a phone): on the dev build on a phone, type an answer, tap Send once, get a no-signal verdict, tap Send once more. Expected: each tap sends, the keyboard stays up through judging, and the button does not move. The builder writes the steps; the owner runs them.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- Any change to the judge, the controller, the director, the timer or the contracts.
- Changing the viewport meta or the hero's `position: fixed` model.
- The result card, the recap and the title screen.
- A native-app style keyboard-avoiding library or any new dependency.
- Android-only behaviour beyond not making it worse.
