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
import {
  fakeRenderer,
  flush,
  type Harness,
  scoredResp,
  setup,
} from "./harness";
import { type PlayActions, PlayView } from "./PlayView";
import {
  DOWNLOAD_NAME,
  MANUAL_HINT,
  type ShareDeps,
  ShareSectionView,
  shareTextFor,
} from "./ShareSection";
import { browserShareEnv, copyWithFallback, type ShareEnv } from "./share-env";
import { ShareModel } from "./share-model";

const noop = () => {};
const actions: PlayActions = {
  start: noop,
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
    <PlayView view={t.director.getView()} actions={actions} share={d} />,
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
  return { t, scene };
}

function inputOf(t: Harness) {
  const s = t.controller.getSnapshot();
  if (s.phase !== "epoch_end") throw new Error("expected epoch end");
  return {
    dayId: s.dayId,
    epoch: s.summary.epoch,
    points: s.share.points,
    tiers: s.share.tiers,
    stage: s.share.stage,
    lossFrom: s.summary.lossStart,
    lossTo: s.summary.lossEnd,
  };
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
    expect(model.canShare).toBe(false);
    expect(await model.copyText("x")).toBe(false);
    expect(model.getState().text).toBe("manual");
    const out = renderToStaticMarkup(
      <ShareSectionView
        input={inputOf(t)}
        deps={deps({ env })}
        state={model.getState()}
        canShare={model.canShare}
        onCopyText={async () => {}}
        onCopyLink={noop}
        onShare={noop}
        onRetake={noop}
      />,
    );
    expect(out).toContain(MANUAL_HINT);
    expect(out).toContain("<textarea");
    expect(out).toContain("readOnly");
    expect(out).not.toContain(">Share<");
    expect(out).toContain("Copy challenge link");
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
  it("is used only when it exists, and carries tiers and the link", async () => {
    const { t } = await finishDay();
    const nativeShare = vi.fn(async () => {});
    const model = new ShareModel({
      env: { nativeShare },
      loadSnapshot: async () => png(),
    });
    expect(model.canShare).toBe(true);
    const d = deps({ env: { nativeShare } });
    const link = buildChallengeLink(BASE, "2026-12-01", inputOf(t).tiers);
    await model.share({
      title: "Hebbel",
      text: shareTextFor(inputOf(t)),
      ...(link ? { url: link } : {}),
    });
    const sent = JSON.stringify(nativeShare.mock.calls);
    expect(sent).not.toContain(ANSWER);
    expect(model.getState().shared).toBe("done");
    const out = renderToStaticMarkup(
      <ShareSectionView
        input={inputOf(t)}
        deps={d}
        state={model.getState()}
        canShare
        onCopyText={async () => {}}
        onCopyLink={noop}
        onShare={noop}
        onRetake={noop}
      />,
    );
    expect(out).toContain(">Share<");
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

  it("shows inline, offers a download link and releases the URL on dispose", async () => {
    const { t } = await finishDay();
    const { env, revoke } = urlEnv();
    const model = new ShareModel({ env, loadSnapshot: async () => png() });
    await model.takeSnapshot();
    const state = model.getState();
    expect(state.picture).toEqual({
      status: "ready",
      src: "blob:http://localhost/abc",
    });
    const out = renderToStaticMarkup(
      <ShareSectionView
        input={inputOf(t)}
        deps={deps({ env })}
        state={state}
        canShare={false}
        onCopyText={async () => {}}
        onCopyLink={noop}
        onShare={noop}
        onRetake={noop}
      />,
    );
    expect(out).toContain(
      '<img class="hb-snap" src="blob:http://localhost/abc"',
    );
    expect(out).toContain(`download="${DOWNLOAD_NAME}"`);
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
    const out = renderToStaticMarkup(
      <ShareSectionView
        input={inputOf(t)}
        deps={deps()}
        state={model.getState()}
        canShare={false}
        onCopyText={async () => {}}
        onCopyLink={noop}
        onShare={noop}
        onRetake={noop}
      />,
    );
    expect(out).not.toContain("<img");
    expect(out).not.toContain("download=");
    expect(out).toContain("No picture this time.");
    expect(out).toContain("HEBBEL #1");
  });

  it("junk results never reach an img or a link (failure path)", async () => {
    const junk: unknown[] = [
      undefined,
      "data:text/html,<script>",
      new Blob(["x"], { type: "text/html" }),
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

  it("the intro shows the challenger's strip before the round", async () => {
    const t = setup();
    t.director.attach();
    await t.controller.start();
    const challenge = readChallenge(
      hashFor([0, 1, 2, 3, 4, 5, 5], 5 + 20 + 45 + 70 + 200),
    );
    const out = html(t, deps({ challenge }));
    expect(out).toContain("The challenger&#x27;s seven tiers");
    expect(out).toContain("Begin training");
    expect(out).not.toContain(INVALID_CHALLENGE_NOTE);
  });

  it("an invalid link shows only the quiet note on the intro (failure path)", async () => {
    const t = setup();
    t.director.attach();
    await t.controller.start();
    const frag = hashFor(good, 9999);
    const out = html(t, deps({ challenge: readChallenge(frag) }));
    expect(out).toContain(INVALID_CHALLENGE_NOTE);
    expect(out).not.toContain("challenger");
    expect(out).not.toContain(frag.slice(3, 20));
    expect(out).not.toContain("9999");
    expect(out).toContain("Begin training");
  });

  it("compares both strips at the end and never changes the player's state", async () => {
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
    expect(ahead).toContain("You&#x27;re ahead.");
    expect(ahead).toContain("You 315B, them 140B");
    const level = html(
      t,
      deps({ challenge: readChallenge(hashFor([3, 3, 3, 3, 3, 3, 3], 315)) }),
    );
    expect(level).toContain("All square.");
    expect(level).toContain("Prompts won 0, lost 0, tied 7.");
    const behind = html(
      t,
      deps({ challenge: readChallenge(hashFor(good, 700)) }),
    );
    expect(behind).toContain("They&#x27;re ahead.");
    expect(behind).toContain("lost 7");
    const other = html(
      t,
      deps({ challenge: readChallenge(hashFor(good, 700, "2026-11-01")) }),
    );
    expect(other).toContain("different day");
  });

  it("compareRuns refuses a short strip (failure path)", () => {
    const c = readChallenge(hashFor(good, 700));
    if (c.status !== "ok") throw new Error("expected ok");
    expect(compareRuns(["fine"], c, "2026-12-01")).toBeNull();
  });
});

describe("the epoch-end page", () => {
  it("shows the strip, the share text and the buttons, and no answer text anywhere", async () => {
    const { t } = await finishDay("fine");
    const out = html(t, deps());
    expect(out).toContain("Epoch 1 done");
    expect(out).toContain("Share card");
    expect(out).toContain("HEBBEL #1  315B");
    expect(out).toContain("Copy challenge link");
    const tiers = inputOf(t).tiers;
    expect(shareTextFor(inputOf(t))).not.toContain(ANSWER);
    const link = buildChallengeLink(BASE, "2026-12-01", tiers) ?? "";
    for (const surface of [out, shareTextFor(inputOf(t)), link]) {
      expect(surface).not.toContain(ANSWER);
      expect(surface).not.toContain("Shown name");
    }
  });

  it("without share deps the page still ends cleanly", async () => {
    const { t } = await finishDay("fine");
    const out = html(t, undefined);
    expect(out).toContain("Epoch 1 done");
    expect(out).not.toContain("Share card");
  });

  it("text is escaped: a hostile challenge never becomes markup", async () => {
    const { t } = await finishDay("fine");
    const out = html(
      t,
      deps({ challenge: readChallenge(`#c=${b64("<img src=x onerror=1>")}`) }),
    );
    expect(out).not.toContain("onerror");
  });
});
