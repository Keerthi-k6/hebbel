import { type Day, DaySchema } from "@hebbel/contracts";
import { tierFromShare } from "@hebbel/scoring";
import { describe, expect, it } from "vitest";
import { contentHash } from "./hash.ts";
import { ContentError, dirs, readJson, writeJsonInside } from "./paths.ts";
import {
  deriveRarity,
  rederiveDayRarity,
  rederiveStagedTiers,
  SHARE_DECIMALS,
  shareSlice,
  storedShares,
} from "./rarity.ts";
import { testDay, tmpRoot } from "./testkit.ts";
import { rarityIssues } from "./verify.ts";

describe("storedShares", () => {
  it("rounds to SHARE_DECIMALS and keeps the sum at 1", () => {
    const out = storedShares([0.95 / 3.5, 0.9 / 3.5, 0.85 / 3.5, 0.8 / 3.5]);
    const sum = out.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 9);
    const factor = 10 ** SHARE_DECIMALS;
    for (const s of out) {
      // Binary floats cannot represent 0.2714 exactly, so compare at the
      // stored resolution instead of expecting an exact integer product.
      expect(s * factor).toBeCloseTo(Math.round(s * factor), 6);
    }
  });

  it("puts the rounding drift on the largest share", () => {
    // 1/3 three ways: two round down, the drift lands on the largest.
    const out = storedShares([1 / 3, 1 / 3, 1 / 3]);
    expect(out.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(Math.max(...out)).toBeCloseTo(0.3334, 4);
  });
});

describe("shareSlice", () => {
  it("snaps the slice back to the stored resolution, so a boundary share keeps its band", () => {
    // The stored shares sum to 1 in decimal, but the float sum can land a
    // hair above 1, which would tip 0.15 into the fine band and 0.05 into
    // emergent without the snap.
    const stored = [
      0.28, 0.15, 0.1, 0.08, 0.07, 0.06, 0.05, 0.05, 0.04, 0.04, 0.04, 0.04,
    ];
    const sum = stored.reduce((a, b) => a + b, 0);
    expect(sum).toBeGreaterThan(1);
    expect(shareSlice(0.15, sum)).toBe(0.15);
    expect(shareSlice(0.05, sum)).toBe(0.05);
    expect(shareSlice(0.28, sum)).toBe(0.28);
  });
});

describe("deriveRarity", () => {
  it("normalises drafted shares and derives the tier from the stored share", () => {
    const out = deriveRarity([
      { display: "npm", estShare: 0.95 },
      { display: "PyPI", estShare: 0.9 },
      { display: "Maven Central", estShare: 0.85 },
      { display: "RubyGems", estShare: 0.8 },
    ]);
    const sum = out.reduce((a, r) => a + r.estShare, 0);
    expect(sum).toBeCloseTo(1, 9);
    // The drafted tiers (if any) are never read: the top answer of an even
    // spread sits near 0.27, which is baseline, not the slop a drafter might
    // have guessed.
    expect(out[0]?.tier).toBe("baseline");
    expect(out[0]?.estShare).toBeCloseTo(0.2714, 4);
    expect(out.every((r) => r.tier === "baseline")).toBe(true);
  });

  it("spreads the tiers when the drafted shares span the bands", () => {
    // The raw shares already sum to 1, so normalisation leaves them alone.
    const out = deriveRarity([
      { display: "Big", estShare: 0.55 },
      { display: "Middle", estShare: 0.2 },
      { display: "Small", estShare: 0.1 },
      { display: "Smaller", estShare: 0.07 },
      { display: "Tiny", estShare: 0.05 },
      { display: "Rarer", estShare: 0.02 },
      { display: "Rarest", estShare: 0.01 },
    ]);
    expect(out.map((r) => r.tier)).toEqual([
      "slop",
      "baseline",
      "fine",
      "fine",
      "fine",
      "emergent",
      "emergent",
    ]);
  });

  it("ignores a drafted tier that disagrees with the share", () => {
    const out = deriveRarity([
      { display: "Common", tier: "frontier", estShare: 0.9 },
      { display: "Rare", tier: "slop", estShare: 0.1 },
    ]);
    expect(out[0]?.tier).toBe("slop");
    expect(out[1]?.tier).toBe("fine");
  });

  it("refuses an answer without a usable share (failure path)", () => {
    for (const bad of [undefined, "0.5", -1, 1.5, Number.NaN]) {
      expect(() =>
        deriveRarity([
          { display: "ok", estShare: 0.5 },
          { display: "bad", estShare: bad as never },
        ]),
      ).toThrow(ContentError);
    }
  });

  it("refuses shares that sum to nothing (failure path)", () => {
    expect(() =>
      deriveRarity([
        { display: "a", estShare: 0 },
        { display: "b", estShare: 0 },
      ]),
    ).toThrow(ContentError);
  });
});

/** A stale pre-P2-38 day: hand tiers, shares that do not even sum to 1. */
const staleDay = (): Day => {
  const day = testDay();
  for (const p of day.prompts) {
    p.answers.forEach((a, n) => {
      a.tier = n === 0 ? "frontier" : "slop";
      a.estShare = 0.2;
    });
  }
  return { ...day, contentVersion: `h${contentHash(day.prompts)}` };
};

describe("rederiveDayRarity (P2-40)", () => {
  it("re-derives the tiers and normalises the shares of a stale day", () => {
    const { day, moves } = rederiveDayRarity(staleDay());
    expect(moves.length).toBeGreaterThan(0);
    for (const p of day.prompts) {
      const sum = p.answers.reduce((a, b) => a + b.estShare, 0);
      expect(sum).toBeCloseTo(1, 9);
      for (const a of p.answers) expect(a.tier).toBe(tierFromShare(a.estShare));
    }
    // The first answer of each prompt was stored frontier at 0.2; with every
    // share at 0.2 the normalised slice is 1/12, which derives fine.
    expect(moves[0]?.fromTier).toBe("frontier");
    expect(moves[0]?.toTier).toBe("fine");
    // Nothing but the tiers, the shares and the version moved.
    expect(day.contentVersion).not.toBe(staleDay().contentVersion);
  });

  it("leaves a day the gate already passes untouched, bit for bit", () => {
    const day = testDay();
    const { day: out, moves } = rederiveDayRarity(day);
    expect(moves).toEqual([]);
    expect(out).toBe(day);
    expect(out.contentVersion).toBe(day.contentVersion);
  });

  it("refuses a prompt whose shares sum to nothing (failure path)", () => {
    const day = testDay();
    const p = day.prompts[0];
    if (!p) throw new Error("fixture");
    for (const a of p.answers) a.estShare = 0;
    expect(() => rederiveDayRarity(day)).toThrow(ContentError);
  });
});

describe("rederiveStagedTiers (P2-40)", () => {
  /** The D-121 gate, wired the way the cli wires it. */
  const gate = (p: Parameters<typeof rarityIssues>[0]) => rarityIssues(p);

  it("re-derives a stale staged day, writes it back and clears the gate", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = staleDay();
    writeJsonInside(d.staging, `${d.stagingDays}/${day.dayId}.json`, day);
    const report = rederiveStagedTiers(root, { gate });
    expect(report.written).toBe(1);
    expect(report.consistent).toBe(0);
    expect(report.failed).toBe(0);
    const r = report.days[0];
    if (!r) throw new Error("fixture");
    expect(r.written).toBe(true);
    expect(r.moves.length).toBeGreaterThan(0);
    expect(r.remaining).toEqual([]);
    const staged = DaySchema.parse(
      readJson(`${d.stagingDays}/${day.dayId}.json`),
    ) as Day;
    expect(staged.contentVersion).not.toBe(day.contentVersion);
    for (const p of staged.prompts)
      for (const a of p.answers) expect(a.tier).toBe(tierFromShare(a.estShare));
  });

  it("skips a consistent day without writing, so its report stays current", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    writeJsonInside(d.staging, `${d.stagingDays}/${day.dayId}.json`, day);
    const first = rederiveStagedTiers(root, { gate });
    expect(first.written).toBe(0);
    expect(first.consistent).toBe(1);
    const staged = readJson(`${d.stagingDays}/${day.dayId}.json`) as Day;
    expect(staged.contentVersion).toBe(day.contentVersion);
  });

  it("is idempotent: a second run writes nothing", () => {
    const root = tmpRoot();
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, staleDay());
    rederiveStagedTiers(root, { gate });
    const second = rederiveStagedTiers(root, { gate });
    expect(second.written).toBe(0);
    expect(second.consistent).toBe(1);
  });

  it("reports a day it cannot fix and still re-derives the rest (failure path)", () => {
    const root = tmpRoot();
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, staleDay());
    const broken = testDay();
    const p = broken.prompts[0];
    if (!p) throw new Error("fixture");
    for (const a of p.answers) a.estShare = 0;
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-02.json`, broken);
    const report = rederiveStagedTiers(root, { gate });
    expect(report.written).toBe(1);
    expect(report.failed).toBe(1);
    const bad = report.days.find((r) => r.dayId === "2026-12-02");
    expect(bad?.error).toMatch(/normalise|sum/i);
    expect(bad?.written).toBe(false);
  });

  it("refuses an unknown --only day (failure path)", () => {
    const root = tmpRoot();
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, testDay());
    expect(() =>
      rederiveStagedTiers(root, { only: "2026-12-09", gate }),
    ).toThrow(/no staged day 2026-12-09/);
  });
});
