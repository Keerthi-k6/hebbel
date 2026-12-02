import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DaySchema } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { BUNDLED_FIXTURES_B64 } from "./bundled.generated";
import {
  dayIdAt,
  findDay,
  loadContent,
  openDays,
  secondsToReset,
} from "./days";

const here = dirname(fileURLToPath(import.meta.url));

describe("bundled content", () => {
  it("is up to date with content/days and content/fixtures", () => {
    const r = spawnSync("node", [
      join(here, "..", "..", "scripts", "build-content.mjs"),
      "--check",
    ]);
    expect(r.status).toBe(0);
  });

  it("falls back to the fixture day only behind the local-play signal (D-029, D-047)", () => {
    const set = loadContent([], BUNDLED_FIXTURES_B64);
    expect(set.days.size).toBe(0);
    const clock = {
      now: new Date("2027-03-04T10:00:00Z"),
      resetUtcOffsetMinutes: 0,
      graceMinutes: 10,
    };
    // Local play (the dev-stub signal): the fixture day stands in.
    expect(openDays(set, clock, true).today?.dayId).toBe("2026-12-01");
    // Production shape: no published day means the empty-day path, never the fixture.
    expect(openDays(set, clock).today).toBeNull();
    expect(openDays(set, clock, false)).toEqual({ today: null, open: [] });
  });

  it("serves a published day for today in both modes, fixture or not", () => {
    const day = DaySchema.parse(
      JSON.parse(atob(BUNDLED_FIXTURES_B64[0] ?? "")),
    );
    const published = btoa(
      JSON.stringify({
        ...day,
        status: "published",
        dayId: "2027-03-04",
        prompts: day.prompts.map((p) => ({
          ...p,
          dayId: "2027-03-04",
          id: `2027-03-04-${p.position}`,
        })),
      }),
    );
    const set = loadContent([published], BUNDLED_FIXTURES_B64);
    const clock = {
      now: new Date("2027-03-04T10:00:00Z"),
      resetUtcOffsetMinutes: 0,
      graceMinutes: 10,
    };
    for (const allowFixture of [false, true]) {
      expect(openDays(set, clock, allowFixture).today?.dayId).toBe(
        "2027-03-04",
      );
    }
  });

  it("the pin serves the fixture day as today whatever is published (P2-30)", () => {
    const day = DaySchema.parse(
      JSON.parse(atob(BUNDLED_FIXTURES_B64[0] ?? "")),
    );
    const published = btoa(
      JSON.stringify({
        ...day,
        status: "published",
        dayId: "2027-03-04",
        prompts: day.prompts.map((p) => ({
          ...p,
          dayId: "2027-03-04",
          id: `2027-03-04-${p.position}`,
        })),
      }),
    );
    const set = loadContent([published], BUNDLED_FIXTURES_B64);
    const clock = {
      now: new Date("2027-03-04T10:00:00Z"),
      resetUtcOffsetMinutes: 0,
      graceMinutes: 10,
    };
    // Pinned: the fixture day is today, the published day for the date is not open.
    const pinned = openDays(set, clock, true, true);
    expect(pinned.today?.dayId).toBe("2026-12-01");
    expect(pinned.open.map((d) => d.dayId)).toEqual(["2026-12-01"]);
    expect(findDay(set, "2027-03-04", clock, true, true).kind).toBe("not_open");
    expect(findDay(set, "2026-12-01", clock, true, true).kind).toBe("open");
    // Without the pin the published day still wins.
    expect(openDays(set, clock, true).today?.dayId).toBe("2027-03-04");
    // And with no fixture bundled the pin changes nothing (the published day serves).
    const noFixture = loadContent([published], []);
    expect(openDays(noFixture, clock, true, true).today?.dayId).toBe(
      "2027-03-04",
    );
  });

  it("rejects a day that fails the contract schema", () => {
    const bad = btoa(JSON.stringify({ schemaVersion: 1, dayId: "2026-12-01" }));
    expect(() => loadContent([bad], [])).toThrow();
  });

  it("ignores a draft day", () => {
    const day = DaySchema.parse(
      JSON.parse(atob(BUNDLED_FIXTURES_B64[0] ?? "")),
    );
    const draft = btoa(JSON.stringify({ ...day, status: "draft" }));
    expect(loadContent([draft], []).days.size).toBe(0);
  });
});

describe("day clock", () => {
  it("applies the reset offset", () => {
    const now = new Date("2026-12-01T23:30:00Z");
    expect(dayIdAt(now, 0)).toBe("2026-12-01");
    expect(dayIdAt(now, 60)).toBe("2026-12-02");
    expect(
      secondsToReset({ now, resetUtcOffsetMinutes: 0, graceMinutes: 10 }),
    ).toBe(1800);
  });
});
