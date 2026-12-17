---
id: P2-70
title: Send tap keeps the keyboard: the dock buttons stop stealing focus from the answer field
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-66]
turn_budget: 30
---

A bug fix in the game dock, from the owner's phone play. No contract change, no server work.

## Goal

On a real phone, one tap on Send submits the answer. P2-66 fixed the layout side and passed its check in an emulated phone, but on the real phone the first tap is still lost and the player taps twice. The remaining bug is the on-screen keyboard: tapping Send blurs the answer field, so the keyboard closes and the dock slides away under the player's thumb. After this task the dock buttons never steal focus from the field, and one tap sends once.

## Origin

The owner re-tested the deployed P2-66 fix on their phone on 2026-12-17: "nope its still the same, if have to press send twice". P2-66's diagnosis was incomplete, not wrong: during judging the field keeps focus and Send does not move, as its emulator check showed. This task encodes the verified diagnosis; it does not re-open P2-66's decisions.

## Diagnosis

- The game screen is pinned to the visible viewport: `.hb-hero` has `height: var(--hb-vh, 100dvh)` (`app/web/src/styles/game.css:98`) and, while a run is in progress, `position: fixed; inset: var(--hb-vt, 0px) 0 auto 0` (`game.css:1039-1043`). `--hb-vh` and `--hb-vt` are kept current from `window.visualViewport` by `app/web/src/components/layout.ts` (`VIEWPORT_H_VAR`/`VIEWPORT_T_VAR`, published in `watchLayout`) through `FloatingLayout`.
- On iOS, tapping the Send button moves focus to the button, blurring the answer field. The keyboard closes, the visual viewport grows back to full height, `--hb-vh` grows, the hero grows, and the dock holding Send slides roughly 400 px down while the finger is still on it. Safari cancels a click whose target moves mid-tap, so the first tap submits nothing; the second tap, at rest, works. That is the owner's symptom: "it's going down, I have to press send again".

## Fix (decided here, so the builder does not guess)

1. **Send stops stealing focus on tap.** Prevent the default on pointerdown on the Send button in `InputBar.tsx`: `onPointerDown={(e) => e.preventDefault()}`, or the equivalent `mousedown`/`touchstart` pair if the builder finds a pointerdown support gap. Preventing pointerdown's default prevents the focus transfer to the button while the click still fires—the standard mobile-web pattern for a send bar that must keep the keyboard open. Keyboard activation (Enter/Space) must stay working; verify it.
2. **Defensive second leg.** The form's `onSubmit` refocuses the answer field, the pattern `keepEditing`/`focusAnswer` already uses (`app/web/src/play/PlayView.tsx:570-590`), so even if something else blurs the field, focus returns within the frame. Keep it minimal: no timers, no focus fights. The refocus belongs in `InputBar.tsx` (the form and `fieldRef` are there); `PlayView.tsx` only if the builder finds a reason it must land in the view. A disabled (expired) field is not refocused.
3. **Suggestion buttons the same.** The suggestion block's two buttons, "Send {suggestion}" and "Keep editing", get the same pointerdown treatment: tapping them must not close the keyboard either. "Keep editing" already refocuses through the view; keep that.
4. **Honest limitation.** The builder cannot exercise a real iOS keyboard in jsdom or Playwright. The acceptance criteria assert the mechanics—pointerdown default prevented, focus kept, submit refocuses, Enter still submits—and the owner re-tests on the real phone, the same hand-off P2-66 used.

## Read first

- `app/web/src/components/InputBar.tsx` (whole file: the form, the Send and suggestion buttons, the P2-66 comment on the field's `disabled`)
- `app/web/src/play/PlayView.tsx` lines 550-620 (`PromptDock`, `focusAnswer`, `focusField`, the `InputBar` use) and lines 295-315 (`keepEditing`)
- `app/web/src/components/layout.ts` (`VIEWPORT_H_VAR`/`VIEWPORT_T_VAR`, `watchLayout`) and `app/web/src/styles/game.css` lines 89-120 and 1005-1043 (the hero pinning the diagnosis leans on)
- `docs/architecture/tasks/README.md` (task fields and rules)
- `tasks/done/P2-68-archive-answers-reveal.md` (the house format for a task file)
- `tasks/done/P2-66-send-tap-eaten-on-mobile.md` (what P2-66 did, so this task references it without duplicating it)

## Allowed files

- `app/web/src/components/InputBar.tsx`
- `app/web/src/components/components.test.tsx` (where the `InputBar` tests live)
- `app/web/src/components/InputBar.test.tsx` (new, if the builder splits the tests out; full path so the merge tool reads it)
- `app/web/src/play/PlayView.tsx` and `app/web/src/play/PlayView.test.tsx` (only if the refocus lands in the view)
- `app/web/src/styles/game.css` (only if a rule must change)
- `tasks/todo/P2-70-send-tap-keeps-keyboard.md` (this file, as the queue moves it)

No contract edits, no API files, nothing else.

## Acceptance criteria

- **Pointerdown on Send has its default prevented.** A test fires a pointerdown on the Send button and proves the default was prevented—a spy on the event, or the focus assertion below—and the click still fires, so one tap sends once.
- **Focus stays on the field (failure path).** With the field focused, a simulated pointerdown on Send does not move `document.activeElement` off the field.
- **Submit refocuses the field.** After the form's submit, `document.activeElement` is the answer field again, within the same handler and with no timer. An expired (disabled) field is not refocused.
- **Suggestion buttons behave the same.** Pointerdown on "Send {suggestion}" and "Keep editing" has its default prevented and does not blur the field; "Keep editing" still refocuses through the view, and "Send {suggestion}" still submits the suggestion.
- **Keyboard still works (failure path).** Enter in the field submits, and Space/Enter on a focused Send button still fires its click—the pointerdown guard must not break keyboard activation. Existing tests stay green.
- Nothing else changes behaviour: no timers, `requestAnimationFrame` loops or repeated focus calls, and the P2-66 behaviour (field read-only while busy, Send inert while busy) is untouched.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Stop condition

If the fix needs any file outside the allowed list—`layout.ts`, another component, a contract, anything under `app/api/`—stop and say so. The same if keyboard activation cannot be kept working behind the pointerdown guard, or if the emulator check contradicts the diagnosis.

## Out of scope

- The viewport meta and the hero's `position: fixed` pinning (P2-66 accepted that model).
- Viewport damping in `layout.ts` (P2-66's optional step 4, never taken).
- The judge, the controller, the timer, the contracts, anything under `app/api/`.
- A keyboard-avoiding library or any new dependency.
- Android-specific behaviour beyond not making it worse.
