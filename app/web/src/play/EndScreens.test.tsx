import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ShareCardView } from "../components/ShareCard";
import { runHome } from "../components/TitleScreen";
import {
  finalPicture,
  HOME_LABEL,
  RecapScreen,
  ResultScreen,
  VIEW_RECAP_LABEL,
} from "./EndScreens";

const share = (over: Partial<Parameters<typeof finalPicture>[0]> = {}) => ({
  number: 12,
  tiers: ["fine", "fine", "fine", "fine", "fine", "fine", "fine"] as never[],
  timedOut: Array(7).fill(false) as boolean[],
  points: 315,
  streak: 1,
  stage: 3 as const,
  ...over,
});

const noop = () => {};
const strip = Array(7).fill("fine");

describe("the picture a run ends on (B-20)", () => {
  it("a run that ends on a hallucination draws the hallucination mascot, not nothing", () => {
    const tiers = ["fine", "fine", "fine", "fine", "fine", "fine", "hall"];
    expect(finalPicture(share({ tiers: tiers as never[] }))).toEqual({
      tier: "hall",
      timedOut: false,
      stage: 3,
    });
  });

  it("a last-round timeout is flagged, so the lost face is drawn", () => {
    const timedOut = [false, false, false, false, false, false, true];
    const tiers = ["fine", "fine", "fine", "fine", "fine", "fine", "hall"];
    expect(finalPicture(share({ tiers: tiers as never[], timedOut }))).toEqual({
      tier: "hall",
      timedOut: true,
      stage: 3,
    });
  });

  it("the stage is the run's, so growth shows as the crown", () => {
    expect(finalPicture(share({ stage: 4 })).stage).toBe(4);
  });

  it("an empty run falls back to hall and never throws (failure path)", () => {
    expect(finalPicture(share({ tiers: [], timedOut: [] }))).toEqual({
      tier: "hall",
      timedOut: false,
      stage: 3,
    });
  });
});

describe("the result screen", () => {
  const html = renderToStaticMarkup(
    <ResultScreen
      score={315}
      strip={strip}
      menu={<span>menu</span>}
      onRecap={noop}
      onHome={noop}
    />,
  );

  it("shows the score as N / 700, the charge and the seven tiers", () => {
    expect(html.replace(/<[^>]+>/g, "")).toContain("315 / 700");
    expect(html).toContain("Pixel charge · 45%");
    expect(html.match(/class="hb-sq"/g)).toHaveLength(7);
  });

  it("has one primary, View recap, and Home as a secondary", () => {
    expect(html.match(/hb-k-primary/g)).toHaveLength(1);
    expect(html).toContain(`hb-k-primary">${VIEW_RECAP_LABEL}</button>`);
    expect(html).toContain(`hb-k-secondary">${HOME_LABEL}</button>`);
  });

  it("has no back arrow: nothing to go back to before it (failure path)", () => {
    expect(html).not.toContain("Back to result");
  });
});

describe("the recap screen without share deps", () => {
  const html = renderToStaticMarkup(
    <RecapScreen
      share={share()}
      dayId="2026-12-01"
      strip={strip}
      menu={<span>menu</span>}
      onBackToResult={noop}
      onHome={noop}
      onHallOfFame={noop}
    />,
  );

  it("still ends on Home, with the back arrow and the mark", () => {
    expect(html).toContain(`hb-k-secondary">${HOME_LABEL}</button>`);
    expect(html).toContain('aria-label="Back to result"');
    expect(html).toContain('aria-label="Hebbel home"');
  });

  it("shows no share picture and no primary without deps (failure path)", () => {
    expect(html).not.toContain("hb-snap");
    expect(html).not.toContain("hb-k-primary");
  });
});

describe("the recap's day stats block (P2-67)", () => {
  const recap = (stats?: Parameters<typeof RecapScreen>[0]["stats"]) =>
    renderToStaticMarkup(
      <RecapScreen
        share={share()}
        dayId="2026-12-01"
        strip={strip}
        menu={<span>menu</span>}
        stats={stats}
        onBackToResult={noop}
        onHome={noop}
        onHallOfFame={noop}
      />,
    );
  const data = {
    dayId: "2026-12-01",
    dayClosed: false as const,
    players: 8,
    estimated: true,
    distribution: [{ minPoints: 300, maxPoints: 399, count: 8 }],
    percentile: 75,
  };

  it("mounts the block between the score block and the actions, quiet until it has something", () => {
    const html = recap({ load: vi.fn() });
    expect(html).toContain("hb-daystats");
    expect(html.indexOf("hb-scoreblock")).toBeLessThan(
      html.indexOf("hb-daystats"),
    );
    expect(html.indexOf("hb-daystats")).toBeLessThan(html.indexOf("Home"));
    expect(html).toContain('data-state="idle"');
  });

  it("does not call the loader while rendering (no request in the served markup)", () => {
    const load = vi.fn();
    recap({ load });
    expect(load).not.toHaveBeenCalled();
  });

  it("shows the seeded data with the player's points marking their bucket", () => {
    const html = recap({ initial: { kind: "ready", data } });
    expect(html).toContain("8 players trained today (estimate)");
    expect(html).toContain("You matched or beat 75% of the network today");
    expect(html).toContain("your bucket");
    expect(html).toContain(HOME_LABEL);
  });

  it("keeps the rest of the recap when the stats fail (failure path)", () => {
    const html = recap({ initial: { kind: "error" } });
    expect(html).toContain("load today&#x27;s stats.");
    expect(html).toContain(`hb-k-secondary">${HOME_LABEL}</button>`);
    expect(html).toContain('aria-label="Run recap"');
  });
});

describe("the menu's Home row", () => {
  it("runs the end screens' own Home when given", () => {
    const onHome = vi.fn();
    const onBackToTitle = vi.fn();
    expect(runHome({ runActive: false, onBackToTitle, onHome })).toBe("home");
    expect(onHome).toHaveBeenCalledOnce();
    expect(onBackToTitle).not.toHaveBeenCalled();
  });

  it("leaves a run through the leave path otherwise", () => {
    const onBackToTitle = vi.fn();
    expect(runHome({ runActive: true, onBackToTitle })).toBe("title");
    expect(onBackToTitle).toHaveBeenCalledOnce();
  });

  it("on the title it only closes the menu (failure path)", () => {
    const onBackToTitle = vi.fn();
    expect(runHome({ runActive: false, onBackToTitle })).toBe("none");
    expect(onBackToTitle).not.toHaveBeenCalled();
  });
});

describe("Copy result is primary only on the recap", () => {
  const view = (copyKind?: "primary" | "secondary") =>
    renderToStaticMarkup(
      <ShareCardView
        input={{ score: 315, tiers: Array(7).fill("fine") }}
        state="idle"
        onCopy={async () => {}}
        {...(copyKind ? { copyKind } : {})}
      />,
    );
  it("is secondary by default, so no other page gets a second primary", () => {
    expect(view()).toContain("hb-k-secondary");
    expect(view()).not.toContain("hb-k-primary");
  });
  it("is primary when the recap asks", () => {
    expect(view("primary")).toContain("hb-k-primary");
  });
});
