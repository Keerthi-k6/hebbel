import { describe, expect, it } from "vitest";
import { inviteCode, leagueSummary, standingsRow } from "./fixtures";
import {
  CreateLeagueRequestSchema,
  INVITE_CODE_LENGTH,
  InviteCodeSchema,
  JoinLeagueRequestSchema,
  LEAGUES_JOIN_PATH,
  LEAGUES_LEAVE_PATH,
  LEAGUES_PATH,
  LEAGUES_STANDINGS_PATH,
  LeagueSummarySchema,
  LeaveLeagueRequestSchema,
  LeaveLeagueResponseSchema,
  ListLeaguesResponseSchema,
  NicknameSchema,
  StandingsRequestSchema,
  StandingsResponseSchema,
  StandingsRowSchema,
} from "./leagues";

const ok = (
  s: { safeParse: (v: unknown) => { success: boolean } },
  v: unknown,
) => s.safeParse(v).success;

describe("paths", () => {
  it("sit under /api/v1/leagues", () => {
    for (const p of [
      LEAGUES_PATH,
      LEAGUES_JOIN_PATH,
      LEAGUES_LEAVE_PATH,
      LEAGUES_STANDINGS_PATH,
    ])
      expect(p.startsWith("/api/v1/leagues")).toBe(true);
  });
});

describe("InviteCodeSchema", () => {
  it("accepts a canonical code and folds lower case up", () => {
    expect(InviteCodeSchema.parse(inviteCode)).toBe(inviteCode);
    expect(InviteCodeSchema.parse(inviteCode.toLowerCase())).toBe(inviteCode);
    expect(InviteCodeSchema.parse("abcdefghjk")).toBe("ABCDEFGHJK");
  });
  it.each([
    ["too short", "7M3QX0K9Z"],
    ["too long", "7M3QX0K9ZTA"],
    ["empty", ""],
    ["an ambiguous I", "7M3QX0K9ZI"],
    ["an ambiguous L", "7M3QX0K9ZL"],
    ["an ambiguous O", "7M3QX0K9ZO"],
    ["an ambiguous U", "7M3QX0K9ZU"],
    ["a hyphen", "7M3QX-0K9Z"],
    ["padding", " 7M3QX0K9Z "],
    ["a case-folding trick", "7M3QX0K9ß"],
    ["a number", 7],
  ])("rejects %s", (_n, v) => expect(ok(InviteCodeSchema, v)).toBe(false));
  it("has the documented length", () => expect(INVITE_CODE_LENGTH).toBe(10));
});

describe("NicknameSchema", () => {
  it("accepts plain names and trims them", () => {
    expect(NicknameSchema.parse("  Ada  ")).toBe("Ada");
    expect(ok(NicknameSchema, "Zoë ✨")).toBe(true);
    expect(ok(NicknameSchema, "x".repeat(20))).toBe(true);
    expect(ok(NicknameSchema, "😀".repeat(20))).toBe(true);
  });
  it.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["too long", "x".repeat(21)],
    ["a zero-width space", "A\u200bda"],
    ["a zero-width joiner", "A\u200dda"],
    ["a right-to-left override", "Ada\u202e"],
    ["a bidi isolate", "\u2066Ada"],
    ["a control character", "Ada\u0007"],
    ["a newline", "Ada\nLovelace"],
    ["a line separator", "Ada\u2028Lovelace"],
    ["not a string", 12],
  ])("rejects %s", (_n, v) => expect(ok(NicknameSchema, v)).toBe(false));
});

describe("league requests", () => {
  it("accepts create, join and leave", () => {
    expect(
      ok(CreateLeagueRequestSchema, { name: "Tuesday club", nickname: "Ada" }),
    ).toBe(true);
    expect(
      ok(JoinLeagueRequestSchema, {
        code: inviteCode.toLowerCase(),
        nickname: "Ada",
      }),
    ).toBe(true);
    expect(ok(LeaveLeagueRequestSchema, {})).toBe(true);
    expect(ok(LeaveLeagueResponseSchema, { left: true })).toBe(true);
  });
  it.each([
    ["an empty league name", { name: "", nickname: "Ada" }],
    ["a 41-character league name", { name: "x".repeat(41), nickname: "Ada" }],
    ["a zero-width league name", { name: "Tues\u200bday", nickname: "Ada" }],
    ["a long nickname", { name: "Club", nickname: "x".repeat(21) }],
    ["a missing nickname", { name: "Club" }],
    ["an extra key", { name: "Club", nickname: "Ada", email: "a@b.c" }],
  ])("rejects create with %s", (_n, v) =>
    expect(ok(CreateLeagueRequestSchema, v)).toBe(false),
  );
  it.each([
    ["a bad code", { code: "nope", nickname: "Ada" }],
    ["a zero-width nickname", { code: inviteCode, nickname: "A\u200bda" }],
    ["no code", { nickname: "Ada" }],
  ])("rejects join with %s", (_n, v) =>
    expect(ok(JoinLeagueRequestSchema, v)).toBe(false),
  );
  it("rejects a leave body with keys and a false reply", () => {
    expect(ok(LeaveLeagueRequestSchema, { leagueId: "x" })).toBe(false);
    expect(ok(LeaveLeagueResponseSchema, { left: false })).toBe(false);
  });
});

describe("league summary and list", () => {
  it("accepts a summary and a list", () => {
    expect(ok(LeagueSummarySchema, leagueSummary())).toBe(true);
    expect(ok(ListLeaguesResponseSchema, { leagues: [leagueSummary()] })).toBe(
      true,
    );
    expect(ok(ListLeaguesResponseSchema, { leagues: [] })).toBe(true);
  });
  it.each([
    ["an unknown role", { ...leagueSummary(), role: "admin" }],
    ["a bad invite code", { ...leagueSummary(), inviteCode: "short" }],
    ["zero members", { ...leagueSummary(), memberCount: 0 }],
    ["a fractional count", { ...leagueSummary(), memberCount: 1.5 }],
    ["a path-unsafe id", { ...leagueSummary(), leagueId: "a/b" }],
    ["an empty id", { ...leagueSummary(), leagueId: "" }],
  ])("rejects %s", (_n, v) => expect(ok(LeagueSummarySchema, v)).toBe(false));
  it("rejects a list holding a bad summary", () => {
    expect(
      ok(ListLeaguesResponseSchema, {
        leagues: [{ ...leagueSummary(), role: "x" }],
      }),
    ).toBe(false);
  });
});

describe("standings", () => {
  it("accepts a request, a row and a response", () => {
    expect(
      ok(StandingsRequestSchema, { period: "week", dayId: "2026-12-01" }),
    ).toBe(true);
    expect(ok(StandingsRowSchema, standingsRow())).toBe(true);
    expect(
      ok(StandingsRowSchema, {
        ...standingsRow(),
        bestTier: null,
        played: false,
      }),
    ).toBe(true);
    expect(
      ok(StandingsResponseSchema, {
        leagueId: "lg_42",
        period: "day",
        dayId: "2026-12-01",
        rows: [standingsRow()],
      }),
    ).toBe(true);
  });
  it.each([
    ["an answer key", { ...standingsRow(), answer: "Pinecone" }],
    ["a display key", { ...standingsRow(), display: "Pinecone" }],
    ["a prompt key", { ...standingsRow(), promptId: "2026-12-01-1" }],
    ["an email key", { ...standingsRow(), email: "a@b.c" }],
    ["an unknown tier", { ...standingsRow(), bestTier: "gold" }],
    ["a negative streak", { ...standingsRow(), streak: -1 }],
    ["a zero-width nickname", { ...standingsRow(), nickname: "A\u200bda" }],
    ["a missing isYou", { ...standingsRow(), isYou: undefined }],
  ])("rejects a row with %s", (_n, v) =>
    expect(ok(StandingsRowSchema, v)).toBe(false),
  );
  it.each([
    ["an unknown period", { period: "month", dayId: "2026-12-01" }],
    ["a bad day id", { period: "day", dayId: "12/01" }],
    ["an extra key", { period: "day", dayId: "2026-12-01", leagueId: "x" }],
  ])("rejects a request with %s", (_n, v) =>
    expect(ok(StandingsRequestSchema, v)).toBe(false),
  );
  it("rejects a response whose row carries an answer", () => {
    expect(
      ok(StandingsResponseSchema, {
        leagueId: "lg_42",
        period: "day",
        dayId: "2026-12-01",
        rows: [{ ...standingsRow(), answer: "x" }],
      }),
    ).toBe(false);
  });
});
