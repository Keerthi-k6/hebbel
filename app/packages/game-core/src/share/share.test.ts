import { TIER_IDS, type TierId } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  challengeTiers,
  decodeChallenge,
  encodeChallenge,
  MAX_ENCODED_LENGTH,
} from "./challenge";
import { pointsFor, shareText } from "./share-text";

const mixed: TierId[] = [
  "slop",
  "fine",
  "hall",
  "emergent",
  "baseline",
  "emergent",
  "frontier",
];
const allHall: TierId[] = Array(7).fill("hall");
const b64 = (s: string) =>
  `#c=${btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;

describe("shareText", () => {
  const base = {
    number: 1,
    mascotStage: 2 as const,
    epoch: 3,
    lossBefore: 2.31,
    lossAfter: 1.987,
  };
  it("matches the locked format", () => {
    expect(shareText({ ...base, tiers: mixed })).toBe(
      "HEBBEL #1  310B  ■ ▨ × ◆ □ ◆ ✚\nmascot: stage 2 (small)\nepoch 3 · loss 2.31 → 1.99",
    );
  });
  it("handles a hallucination-only day", () => {
    const t = shareText({ ...base, tiers: allHall });
    expect(t.split("\n")[0]).toBe("HEBBEL #1  0B  × × × × × × ×");
  });
  it("rejects the wrong number of tiers", () => {
    expect(() => shareText({ ...base, tiers: mixed.slice(0, 6) })).toThrow(
      RangeError,
    );
  });
  it("rejects non-finite numbers", () => {
    expect(() =>
      shareText({ ...base, tiers: mixed, lossAfter: Number.NaN }),
    ).toThrow(RangeError);
  });
});

describe("challenge link", () => {
  it("round trips and recomputes points", () => {
    const frag = encodeChallenge("2026-11-28", mixed);
    expect(frag.startsWith("#c=")).toBe(true);
    expect(frag).toMatch(/^#c=[A-Za-z0-9_-]+$/);
    const r = decodeChallenge(frag);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.payload.d).toBe("2026-11-28");
      expect(r.payload.s).toBe(pointsFor(mixed));
      expect(challengeTiers(r.payload)).toEqual(mixed);
    }
  });
  it("round trips a hallucination-only day", () => {
    const r = decodeChallenge(encodeChallenge("2026-01-01", allHall));
    expect(r.ok && r.payload.s).toBe(0);
    expect(r.ok && challengeTiers(r.payload)).toEqual(allHall);
  });
  it("round trips every tier", () => {
    const t = [...TIER_IDS, "hall"] as TierId[];
    const r = decodeChallenge(encodeChallenge("2026-02-02", t));
    expect(r.ok && challengeTiers(r.payload)).toEqual(t);
  });
  it("keeps Unicode glyphs out of the link and in the share text", () => {
    expect(encodeChallenge("2026-11-28", mixed)).not.toMatch(/[×■□▨◆✚]/);
    expect(
      shareText({
        number: 9,
        tiers: mixed,
        mascotStage: 4,
        epoch: 1,
        lossBefore: 1,
        lossAfter: 0.5,
      }),
    ).toContain("✚");
  });
  it("decodes UTF-8 JSON bytes correctly", () => {
    // a payload with a non-ASCII key must fail schema, not crash
    const bytes = unescape(encodeURIComponent('{"v":1,"é":"✚"}'));
    expect(decodeChallenge(b64(bytes))).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
  it("rejects a tampered score", () => {
    const json = JSON.stringify({
      v: 1,
      d: "2026-11-28",
      t: [0, 0, 0, 0, 0, 0, 0],
      s: 700,
    });
    expect(decodeChallenge(b64(json))).toEqual({
      ok: false,
      reason: "tampered",
    });
  });
  it("rejects tampered tiers", () => {
    const json = JSON.stringify({
      v: 1,
      d: "2026-11-28",
      t: [9, 0, 0, 0, 0, 0, 0],
      s: 0,
    });
    expect(decodeChallenge(b64(json))).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
  it("rejects extra keys", () => {
    const json = JSON.stringify({
      v: 1,
      d: "2026-11-28",
      t: [0, 0, 0, 0, 0, 0, 0],
      s: 0,
      a: "answer",
    });
    expect(decodeChallenge(b64(json))).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
  it("rejects oversized input", () => {
    expect(decodeChallenge(`#c=${"A".repeat(MAX_ENCODED_LENGTH + 1)}`)).toEqual(
      { ok: false, reason: "oversized" },
    );
  });
  it("rejects garbage", () => {
    for (const bad of [
      "",
      "#c=",
      "#x=abc",
      "#c=!!!",
      "#c=%%%",
      b64("not json"),
      "#c=a",
    ]) {
      const r = decodeChallenge(bad);
      expect(r.ok).toBe(false);
    }
  });
  it("rejects invalid UTF-8", () => {
    expect(decodeChallenge(b64("\xff\xfe")).ok).toBe(false);
  });
});
