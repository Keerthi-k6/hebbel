# Play-through protocol (owner rule, 2026-12-02)

After every UI or flow change, and before telling the owner a deploy is ready, the corp session plays the game end to end and logs what it finds in `ops/bugs-*.md`. The tests are not enough: the first phone test found nine bugs that all tests passed.

## Journeys to walk each time

1. Fresh visitor: gate (live only), home, Begin training, seven rounds, result, recap, View answers, Back to title.
2. Reload at each step (home, mid-run, after the result, in the recap): it must land on home, with Resume or the finished-day state as designed.
3. Browser back from the recap, result and a round.
4. Return visit the same day: finished-day home, View result, Come back tomorrow.
5. Other pages: How to play, About, Privacy, Archive, Hall of Fame, the FAQ, the footer.
6. A wrong answer, a no-signal answer and a timeout: nothing reveals the accepted answers early.

## Viewports

390x844 and 360x640 (phone), 768x1024 (tablet), 1280x800 and 1440x900 (laptop). Check text clipping, overlapping boxes, buttons off the screen, the bottom bar, and the console for errors.

## How

- Local build: the dev servers (`npm run dev` from `app/`, ports 4321 and 8787) with the fixture judge. It scores everything as valid, so wrong answers need the live site.
- Live site: behind the passphrase gate. The owner types the passphrase once in the browser window the assistant drives; the cookie then stays in that browser and the assistant never sees the passphrase.
- Tools: the Chrome DevTools tooling (screenshots at each step, page snapshots, script steps, console and network checks, Lighthouse for mobile). Screenshots go to `ops/screenshots/` and are not committed.
- Stop the dev servers when done, so the queue session's test runs do not hit busy ports.
