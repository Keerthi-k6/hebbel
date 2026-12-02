import { PLAYER_STATE_KEY, type TierId } from "@hebbel/contracts";
import { decodeChallenge } from "@hebbel/game-core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  buildChallengeLink,
  compareRuns,
  INVALID_CHALLENGE_NOTE,
  readChallenge,
} from "./challenge";
import { finalPicture } from "./EndScreens";
import {
  fakeRenderer,
  flush,
  type Harness,
  scoredResp,
  setup,
} from "./harness";
import { type PlayActions, PlayView } from "./PlayView";
import {
  answerLine,
  HALL_OF_FAME_HREF,
  MANUAL_HINT,
  PICTURE_FAILED_NOTE,
  type ShareDeps,
  ShareSectionView,
} from "./ShareSection";
import { browserShareEnv, copyWithFallback, type ShareEnv } from "./share-env";
import { INITIAL_SHARE_STATE, ShareModel } from "./share-model";

const noop = () => {};
/** The visible text of a markup string: tags dropped, entities left alone. */
const textOf = (markup: string) => markup.replace(/<[^>]+>/g, "");
const actions: PlayActions = {
  start: noop,
  title: noop,
  result: noop,
  recap: noop,
  next: noop,
  submit: noop,
  retry: noop,
  skip: noop,
  replay: noop,
  settings: noop,
};
const ANSWER = "zzqq-secret-answer";
const BASE = "http://192.168.1.5:4321/";
const png = () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });

function b64(text: string): string {
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const hashFor = (t: number[], s: number, d = "2026-12-01") =>
  `#c=${b64(JSON.stringify({ v: 1, d, t, s }))}`;

function deps(over: Partial<ShareDeps> = {}): ShareDeps {
  return {
    challenge: { status: "none" },
    env: {},
    linkBase: BASE,
    loadSnapshot: async () => png(),
    ...over,
  };
}

function html(t: Harness, d: ShareDeps | undefined): string {
  return renderToStaticMarkup(
    <PlayView
      view={t.director.getView()}
      actions={actions}
      share={d}
      storage={t.storage}
    />,
  );
}

async function finishDay(tier: TierId = "fine") {
  const t = setup();
  const scene = fakeRenderer();
  t.director.attach();
  t.director.setRenderer(scene.r);
  await t.controller.start();
  t.controller.continue();
  for (let i = 0; i < 7; i++) {
    t.api.answer.mockResolvedValueOnce(scoredResp(tier));
    await t.controller.submit(ANSWER);
    await flush();
    scene.finish();
    await flush();
    t.controller.continue();
  }
  // The last verdict leads to the result screen; the recap opens by choice (UI v2 stage 4).
  t.controller.showRecap();
  return { t, scene };
}

function inputOf(t: Harness) {
  const s = t.controller.getSnapshot();
  if (s.phase !== "epoch_end") throw new Error("expected epoch end");
  return {
    dayId: s.dayId,
    points: s.share.points,
    tiers: s.share.tiers,
    strip: s.strip,
    picture: finalPicture(s.share),
  };
}

function viewOf(
  t: Harness,
  d: ShareDeps,
  state: Partial<typeof INITIAL_SHARE_STATE> = {},
): string {
  return renderToStaticMarkup(
    <ShareSectionView
      input={inputOf(t)}
      deps={d}
      state={{ ...INITIAL_SHARE_STATE, ...state }}
      answers={[]}
      onCopyText={async () => {}}
      onCopyLink={noop}
    />,
  );
}

describe("copy", () => {
  it("uses the clipboard API when it exists", async () => {
    const writeText = vi.fn(async () => {});
    const env = browserShareEnv({ navigator: { clipboard: { writeText } } });
    expect(await copyWithFallback(env, "hi")).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("hi");
  });

  it("falls back to execCommand when the clipboard rejects", async () => {
    const env: ShareEnv = {
      clipboardWrite: async () => {
        throw new Error("denied");
      },
      execCopy: () => true,
    };
    expect(await copyWithFallback(env, "hi")).toBe("copied");
  });

  it("a window with neither API: manual, no share button, no error (failure path)", async () => {
    const env = browserShareEnv({});
    expect(env.clipboardWrite).toBeUndefined();
    expect(env.nativeShare).toBeUndefined();
    expect(env.execCopy).toBeUndefined();
    const { t } = await finishDay();
    const model = new ShareModel({ env, loadSnapshot: async () => png() });
    expect(await model.copyText("x")).toBe(false);
    expect(model.getState().text).toBe("manual");
    const out = viewOf(t, deps({ env }), { text: "manual" });
    expect(out).toContain("Select the result and copy it.");
    expect(out).toContain("<textarea");
    expect(out).toContain("readOnly");
    expect(out).not.toContain(">Share<");
    expect(out).toContain("Challenge a friend");
  });

  it("execCommand path: selects a hidden read-only field and removes it", async () => {
    const calls: string[] = [];
    const field = {
      value: "",
      readOnly: false,
      style: {} as Record<string, string>,
      setAttribute: noop,
      focus: () => calls.push("focus"),
      select: () => calls.push("select"),
    };
    const env = browserShareEnv({
      document: {
        body: {
          appendChild: () => calls.push("append"),
          removeChild: () => calls.push("remove"),
        },
        createElement: () => field,
        execCommand: (c: string) => {
          calls.push(c);
          return true;
        },
      },
    });
    expect(await copyWithFallback(env, "hello")).toBe("copied");
    expect(field.value).toBe("hello");
    expect(field.readOnly).toBe(true);
    expect(calls).toEqual(["append", "focus", "select", "copy", "remove"]);
  });

  it("execCommand returning false or throwing ends in manual (failure path)", async () => {
    expect(await copyWithFallback({ execCopy: () => false }, "x")).toBe(
      "manual",
    );
    expect(
      await copyWithFallback(
        {
          execCopy: () => {
            throw new Error("no");
          },
        },
        "x",
      ),
    ).toBe("manual");
  });
});

describe("native share", () => {
  it("the model carries tiers and the link when the sheet exists", async () => {
    const { t } = await finishDay();
    const nativeShare = vi.fn(async () => {});
    const model = new ShareModel({
      env: { nativeShare },
      loadSnapshot: async () => png(),
    });
    expect(model.canShare).toBe(true);
    const link = buildChallengeLink(BASE, "2026-12-01", inputOf(t).tiers);
    await model.share({
      title: "Hebbel",
      text: "HEBBEL · 315 / 700",
      ...(link ? { url: link } : {}),
    });
    const sent = JSON.stringify(nativeShare.mock.calls);
    expect(sent).not.toContain(ANSWER);
    expect(model.getState().shared).toBe("done");
  });

  it("a cancelled sheet is quiet, a real failure falls back to the text field (failure path)", async () => {
    const abort = Object.assign(new Error("x"), { name: "AbortError" });
    const m1 = new ShareModel({
      env: {
        nativeShare: async () => {
          throw abort;
        },
      },
      loadSnapshot: async () => png(),
    });
    await m1.share({ title: "t", text: "x" });
    expect(m1.getState().shared).toBe("idle");
    expect(m1.getState().text).toBe("idle");
    const m2 = new ShareModel({
      env: {
        nativeShare: async () => {
          throw new Error("boom");
        },
      },
      loadSnapshot: async () => png(),
    });
    await m2.share({ title: "t", text: "x" });
    expect(m2.getState().shared).toBe("failed");
    expect(m2.getState().text).toBe("manual");
  });
});

describe("snapshot picture", () => {
  const urlEnv = () => {
    const revoke = vi.fn();
    const env: ShareEnv = {
      createObjectURL: () => "blob:http://localhost/abc",
      revokeObjectURL: revoke,
    };
    return { env, revoke };
  };

  it("shows inline and releases the URL on dispose", async () => {
    const { t } = await finishDay();
    const { env, revoke } = urlEnv();
    const model = new ShareModel({ env, loadSnapshot: async () => png() });
    await model.takeSnapshot();
    const state = model.getState();
    expect(state.picture).toEqual({
      status: "ready",
      src: "blob:http://localhost/abc",
    });
    const out = viewOf(t, deps({ env }), state);
    expect(out).toContain(
      '<img class="hb-snap" src="blob:http://localhost/abc"',
    );
    model.dispose();
    expect(revoke).toHaveBeenCalledWith("blob:http://localhost/abc");
  });

  it("retaking releases the old URL first", async () => {
    const { env, revoke } = urlEnv();
    const model = new ShareModel({ env, loadSnapshot: async () => png() });
    await model.takeSnapshot();
    await model.takeSnapshot();
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("a rejecting snapshot leaves the card without a picture, and copy still works (failure path)", async () => {
    const { t } = await finishDay();
    const { env } = urlEnv();
    const write = vi.fn(async () => {});
    const model = new ShareModel({
      env: { ...env, clipboardWrite: write },
      loadSnapshot: async () => {
        throw new Error("no scene");
      },
    });
    await model.takeSnapshot();
    expect(model.getState().picture.status).toBe("none");
    expect(await model.copyText("x")).toBe(true);
    const out = viewOf(t, deps(), model.getState());
    expect(out).not.toContain("<img");
    expect(out).toContain(PICTURE_FAILED_NOTE);
    expect(out).toContain("HEBBEL · 315 / 700");
  });

  it("junk results never reach an img or a link (failure path)", async () => {
    const junk: unknown[] = [
      undefined,
      "data:text/html,<script>",
      new Blob(["x"], { type: "text/html" }),
      // An empty picture is never shown (B-20).
      new Blob([], { type: "image/png" }),
    ];
    for (const j of junk) {
      const model = new ShareModel({
        env: urlEnv().env,
        loadSnapshot: async () => j as Blob,
      });
      await model.takeSnapshot();
      expect(model.getState().picture.status).toBe("none");
    }
    const bad = new ShareModel({
      env: {
        createObjectURL: () => "javascript:alert(1)",
        revokeObjectURL: vi.fn(),
      },
      loadSnapshot: async () => png(),
    });
    await bad.takeSnapshot();
    expect(bad.getState().picture.status).toBe("none");
    const missing = new ShareModel({
      env: {},
      loadSnapshot: async () => png(),
    });
    await missing.takeSnapshot();
    expect(missing.getState().picture.status).toBe("none");
  });

  it("a snapshot that arrives after the view closed is dropped, not leaked", async () => {
    const { env, revoke } = urlEnv();
    let release: (b: Blob) => void = noop;
    const model = new ShareModel({
      env,
      loadSnapshot: () => new Promise<Blob>((r) => (release = r)),
    });
    const p = model.takeSnapshot();
    model.dispose();
    release(png());
    await p;
    expect(revoke).not.toHaveBeenCalled();
    expect(model.getState().picture.status).toBe("loading");
  });

  it("a snapshot that never answers gives up", async () => {
    vi.useFakeTimers();
    try {
      const model = new ShareModel({
        env: urlEnv().env,
        loadSnapshot: () => new Promise<Blob>(noop),
        timeoutMs: 50,
      });
      const p = model.takeSnapshot();
      await vi.advanceTimersByTimeAsync(60);
      await p;
      expect(model.getState().picture.status).toBe("none");
    } finally {
      vi.useRealTimers();
    }
  });

  it("the director asks the renderer, and rejects without one", async () => {
    const { t, scene } = await finishDay();
    const blob = png();
    (scene.r as unknown as { snapshot: () => Promise<Blob> }).snapshot = vi.fn(
      async () => blob,
    );
    await expect(t.director.snapshot()).resolves.toBe(blob);
    const bare = setup();
    await expect(bare.director.snapshot()).rejects.toThrow();
  });
});

describe("challenge link", () => {
  const good = [5, 5, 5, 5, 5, 5, 5];

  it("builds with game-core and carries tiers and the day only", async () => {
    const { t } = await finishDay();
    const link = buildChallengeLink(BASE, "2026-12-01", inputOf(t).tiers);
    expect(link?.startsWith(`${BASE}#c=`)).toBe(true);
    const frag = link?.slice(BASE.length) ?? "";
    const dec = decodeChallenge(frag);
    expect(dec.ok).toBe(true);
    expect(frag).not.toContain(ANSWER);
    expect(
      atob(frag.slice(3).replace(/-/g, "+").replace(/_/g, "/")),
    ).not.toContain(ANSWER);
  });

  it("no link when the day or tiers are invalid (failure path)", () => {
    expect(buildChallengeLink(BASE, "tomorrow", ["fine"])).toBeNull();
  });

  it("reads a valid fragment, points from the tiers", () => {
    const c = readChallenge(hashFor(good, 700));
    expect(c).toEqual({
      status: "ok",
      dayId: "2026-12-01",
      tiers: Array(7).fill("frontier"),
      points: 700,
    });
  });

  it("a tampered s is rejected, nothing is shown from it (failure path)", () => {
    expect(readChallenge(hashFor(good, 9999))).toEqual({ status: "invalid" });
  });

  it("oversized and malformed fragments are invalid (failure paths)", () => {
    expect(readChallenge(`#c=${"A".repeat(400)}`)).toEqual({
      status: "invalid",
    });
    expect(readChallenge("#c=!!!")).toEqual({ status: "invalid" });
    expect(readChallenge("#c=")).toEqual({ status: "invalid" });
    expect(readChallenge(`#c=${b64("not json")}`)).toEqual({
      status: "invalid",
    });
    expect(
      readChallenge(
        `#c=${b64(JSON.stringify({ v: 1, d: "x", t: [1], s: 0 }))}`,
      ),
    ).toEqual({ status: "invalid" });
    expect(
      readChallenge(
        `#c=${b64(JSON.stringify({ v: 1, d: "2026-12-01", t: good, s: 700, answer: ANSWER }))}`,
      ),
    ).toEqual({ status: "invalid" });
  });

  it("other fragments are not ours", () => {
    expect(readChallenge("")).toEqual({ status: "none" });
    expect(readChallenge("#")).toEqual({ status: "none" });
    expect(readChallenge("#top")).toEqual({ status: "none" });
  });

  it("the recipient screen shows the nameless intro and the challenger's strip", async () => {
    const t = setup();
    t.director.attach();
    await t.controller.start();
    const challenge = readChallenge(hashFor([0, 1, 2, 3, 4, 5, 5], 340));
    const out = html(t, deps({ challenge }));
    expect(out).toContain("A friend scored 340. Can you beat it?");
    expect(out).toContain("Same seven prompts. Same time limit.");
    expect(out).toContain("The challenger&#x27;s seven tiers");
    expect(out).toContain("Begin training");
    expect(out).not.toContain(INVALID_CHALLENGE_NOTE);
  });

  it("a challenge from another day says the prompts differ", async () => {
    const t = setup();
    t.director.attach();
    await t.controller.start();
    const challenge = readChallenge(
      hashFor([0, 1, 2, 3, 4, 5, 5], 340, "2026-11-01"),
    );
    const out = html(t, deps({ challenge }));
    expect(out).toContain("A different day, so the prompts differ.");
    expect(out).not.toContain("Same seven prompts.");
  });

  it("an invalid link shows the quiet note and Back to title (failure path)", async () => {
    const t = setup();
    t.director.attach();
    await t.controller.start();
    const frag = hashFor(good, 9999);
    const out = html(t, deps({ challenge: readChallenge(frag) }));
    // The apostrophe renders escaped in static markup.
    expect(out).toContain("This challenge link couldn&#x27;t be opened.");
    expect(out).toContain("Back to title");
    expect(out).not.toContain("challenger");
    expect(out).not.toContain(frag.slice(3, 20));
    expect(out).not.toContain("9999");
    expect(out).toContain("Begin training");
  });

  it("compares both runs at the end and never changes the player's state", async () => {
    const t0 = setup();
    t0.director.attach();
    await t0.controller.start();
    const before = t0.storage.getItem(PLAYER_STATE_KEY);
    html(
      t0,
      deps({ challenge: readChallenge(hashFor([0, 1, 2, 3, 4, 5, 5], 340)) }),
    );
    expect(t0.storage.getItem(PLAYER_STATE_KEY)).toBe(before);

    const { t } = await finishDay("fine");
    const mine = inputOf(t);
    expect(mine.points).toBe(315);
    const ahead = html(
      t,
      deps({ challenge: readChallenge(hashFor([2, 2, 2, 2, 2, 2, 2], 140)) }),
    );
    expect(ahead).toContain("You beat the challenge. +175 pts");
    const level = html(
      t,
      deps({ challenge: readChallenge(hashFor([3, 3, 3, 3, 3, 3, 3], 315)) }),
    );
    expect(level).toContain("You tied the challenge.");
    const behind = html(
      t,
      deps({ challenge: readChallenge(hashFor(good, 700)) }),
    );
    expect(behind).toContain("385 pts short.");
    // The planner amendment: no "Train again" action anywhere in the recap.
    expect(behind).not.toContain("Train again");
    const other = html(
      t,
      deps({ challenge: readChallenge(hashFor(good, 700, "2026-11-01")) }),
    );
    expect(other).toContain("A different day, so the prompts differ.");
  });

  it("compareRuns refuses a short strip (failure path)", () => {
    const c = readChallenge(hashFor(good, 700));
    if (c.status !== "ok") throw new Error("expected ok");
    expect(compareRuns(["fine"], c, "2026-12-01")).toBeNull();
  });
});

describe("the run recap", () => {
  it("shows the brief's copy: label, score, charge, strip label and actions", async () => {
    const { t } = await finishDay("fine");
    const out = html(t, deps());
    expect(out).toContain("Training complete");
    expect(textOf(out)).toContain("315 / 700");
    expect(out).toContain("Pixel charge · 45%");
    expect(out).toContain("Your signal");
    expect(out).toContain("Copy result");
    expect(out).toContain("Challenge a friend");
    expect(out).toContain("Set a score to beat · 315 pts.");
    expect(out).toContain("View answers");
    expect(out).toContain("View Hall of Fame");
    expect(out).toContain(`href="${HALL_OF_FAME_HREF}"`);
    // The first record reads as a personal best.
    expect(out).toContain("Personal best set.");
    // The old epoch panel is gone.
    expect(out).not.toContain("Epoch 1 done");
    expect(out).not.toContain("315B");
  });

  it("the tiles carry round number, tier and points for assistive tech", async () => {
    const { t } = await finishDay("fine");
    const out = html(t, deps());
    expect(out).toContain('aria-label="Round 1 · Fine-tuned · 45 pts"');
    expect(out).toContain('aria-label="Round 7 · Fine-tuned · 45 pts"');
  });

  it("the private answers list is open by default and holds the round's answers (UI v2 stage 4)", async () => {
    const { t } = await finishDay("fine");
    const out = html(t, deps());
    expect(out).toMatch(/<details class="hb-private" open/);
    // One line per round, seven in all, each with the typed text, the tier and the points.
    expect(out.match(/Shown name · Fine-tuned · 45 pts/g)?.length).toBe(7);
    expect(out).toContain("Shown name · Fine-tuned · 45 pts");
    // A timeout row reads as signal lost, a missing one as not answered.
    expect(answerLine({ kind: "timeout" })).toBe("Signal lost · 0 pts");
    expect(answerLine({ kind: "none" })).toBe("Not answered");
  });

  it("View answers renders only in the recap, never mid-round", async () => {
    const t = setup();
    t.director.attach();
    await t.controller.start();
    t.controller.continue();
    expect(html(t, deps())).not.toContain("View answers");
  });

  it("without share deps the recap still ends cleanly", async () => {
    const { t } = await finishDay("fine");
    const out = html(t, undefined);
    expect(out).toContain("Training complete");
    expect(textOf(out)).toContain("315 / 700");
    expect(out).not.toContain("Your signal");
    expect(out).not.toContain("View answers");
  });

  it("the share text and the link never carry an answer or a prompt (failure path)", async () => {
    const { t } = await finishDay("fine");
    const out = html(t, deps());
    const text = `HEBBEL · 315 / 700\n▨ ▨ ▨ ▨ ▨ ▨ ▨\nPixel charge · 45%`;
    expect(out).toContain(text);
    const link = buildChallengeLink(BASE, "2026-12-01", inputOf(t).tiers) ?? "";
    for (const surface of [text, link]) {
      expect(surface).not.toContain(ANSWER);
      expect(surface).not.toContain("Shown name");
      expect(surface).not.toContain("Name a vector database");
    }
    // The typed answer never reaches the page either: only the display name does.
    expect(out).not.toContain(ANSWER);
  });

  it("text is escaped: a hostile challenge never becomes markup", async () => {
    const { t } = await finishDay("fine");
    const out = html(
      t,
      deps({ challenge: readChallenge(`#c=${b64("<img src=x onerror=1>")}`) }),
    );
    expect(out).not.toContain("onerror");
  });

  it("a corrupt stored state reads as no record and no answers (failure path)", async () => {
    const { t } = await finishDay("fine");
    t.storage.setItem(PLAYER_STATE_KEY, "{not json");
    const out = html(t, deps());
    expect(out).toContain("Training complete");
    expect(out).not.toContain("Personal best set.");
    expect(out).not.toContain("View answers");
  });

  it("the recap is one layer with its own scrolling panel and the shared top bar (UI v2 stage 4)", async () => {
    const { t } = await finishDay("fine");
    const out = html(t, deps());
    expect(out).toContain('class="hb-endlayer" data-screen="recap"');
    expect(out).toContain(
      'class="hb-endpanel hb-recap" aria-label="Run recap"',
    );
    // The top bar: back arrow, the mark linking home, Menu and sound.
    expect(out).toContain('aria-label="Back to result"');
    expect(out).toContain('aria-label="Hebbel home"');
    expect(out).toContain(">Menu</button>");
    // Home and Hall of Fame: Home is a button, Hall of Fame a quiet link.
    expect(out).toContain('hb-k-secondary">Home</button>');
    expect(out).toMatch(
      /class="hb-k-quiet hb-halllink"[^>]*>View Hall of Fame/,
    );
    // One primary on the screen: Copy result.
    expect(out.match(/hb-k-primary/g)?.length).toBe(1);
    expect(out).not.toContain("hb-recaplayer");
    // Failure path: a phase that is not the recap mounts no layer.
    const t2 = setup();
    t2.director.attach();
    await t2.controller.start();
    t2.controller.continue();
    expect(html(t2, deps())).not.toContain("hb-endlayer");
  });

  it("the picture slot is empty until the picture is ready, and a failed picture says what still works (B-17, B-20)", async () => {
    const { t } = await finishDay("fine");
    const loading = viewOf(t, deps());
    expect(loading).not.toContain("hb-snap");
    const none = viewOf(t, deps(), { picture: { status: "none" } });
    expect(none).not.toContain("hb-snap");
    expect(none).toContain(PICTURE_FAILED_NOTE);
    expect(none).not.toContain("did not load");
    const ready = viewOf(t, deps(), {
      picture: { status: "ready", src: "blob:http://x/1" },
    });
    expect(ready).toContain('class="hb-snap"');
    expect(ready).toContain('width="480" height="270"');
  });

  it("the share text carries no answers even with a picture (failure path)", async () => {
    const { t } = await finishDay("fine");
    const ready = viewOf(t, deps(), {
      picture: { status: "ready", src: "blob:http://x/1" },
    });
    // The alt text names the mascot, never an answer.
    expect(ready).toContain('alt="Your pixel mascot after the run"');
    expect(ready).not.toContain(ANSWER);
  });
});

describe("challenge link actions", () => {
  it("the copied state shows the link action and the success line", async () => {
    const { t } = await finishDay("fine");
    const out = viewOf(t, deps(), { link: "copied" });
    expect(out).toContain("Challenge a friend");
    expect(out).toContain("Copy challenge link");
    expect(out).toContain("Challenge link copied.");
  });

  it("the manual fallback keeps the select-and-copy field (failure path)", async () => {
    const { t } = await finishDay("fine");
    const out = viewOf(t, deps(), { link: "manual" });
    expect(out).toContain(MANUAL_HINT);
    expect(out).toContain("<textarea");
    expect(out).toContain("Copy challenge link");
    expect(out).not.toContain("Challenge link copied.");
  });
});
