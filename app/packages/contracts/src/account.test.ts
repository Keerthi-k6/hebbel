import { describe, expect, it } from "vitest";
import {
  AccountErrorCodeSchema,
  AccountErrorResponseSchema,
  AUTH_DELETE_PATH,
  AUTH_EXPORT_PATH,
  AUTH_LINK_PATH,
  AUTH_ME_PATH,
  AUTH_SYNC_PATH,
  DeleteAccountRequestSchema,
  ExportResponseSchema,
  LinkRequestSchema,
  LinkResponseSchema,
  MeResponseSchema,
  SyncPutRequestSchema,
  SyncPutResponseSchema,
  SyncStateResponseSchema,
} from "./account";
import {
  AnswerResponseSchema,
  ErrorCodeSchema,
  ErrorResponseSchema,
} from "./api";
import { WorkerEnvSchema } from "./config";
import { dayRecord, meSignedIn, playerState, uuid } from "./fixtures";
import {
  HISTORY_DAYS,
  PlayerAccountSchema,
  PlayerStateV1Schema,
} from "./player-state";

const ok = (
  s: { safeParse: (v: unknown) => { success: boolean } },
  v: unknown,
) => s.safeParse(v).success;

describe("paths", () => {
  it("sit under /api/v1/auth", () => {
    for (const p of [
      AUTH_ME_PATH,
      AUTH_LINK_PATH,
      AUTH_SYNC_PATH,
      AUTH_EXPORT_PATH,
      AUTH_DELETE_PATH,
    ])
      expect(p.startsWith("/api/v1/auth/")).toBe(true);
  });
});

describe("existing contracts are unchanged", () => {
  it("PlayerStateV1 fixtures parse as before, with and without an account", () => {
    expect(ok(PlayerStateV1Schema, playerState())).toBe(true);
    expect(
      ok(PlayerStateV1Schema, {
        ...playerState(),
        account: { userId: "u1", syncedAt: null },
      }),
    ).toBe(true);
    expect(
      ok(PlayerStateV1Schema, { ...playerState(), account: { userId: "" } }),
    ).toBe(false);
  });
  it("AnswerResponse and ErrorResponse fixtures parse as before", () => {
    expect(
      ok(AnswerResponseSchema, {
        kind: "no_signal",
        attemptsLeft: 1,
        reason: "unrecognised",
      }),
    ).toBe(true);
    expect(
      ok(AnswerResponseSchema, { kind: "no_signal", reason: "unrecognised" }),
    ).toBe(false);
    expect(
      ok(ErrorResponseSchema, {
        error: { code: "rate_limited", message: "slow down" },
      }),
    ).toBe(true);
    expect(
      ok(ErrorResponseSchema, {
        error: { code: "unauthorized", message: "x" },
      }),
    ).toBe(false);
  });
  it("ErrorCodeSchema is not widened", () => {
    expect(ErrorCodeSchema.options).toEqual([
      "bad_request",
      "not_found",
      "day_not_open",
      "rate_limited",
      "payload_too_large",
      "internal",
    ]);
  });
});

describe("PlayerAccountSchema", () => {
  it.each([
    [{ userId: "u1", syncedAt: null }, true],
    [{ userId: "u1", syncedAt: "2026-12-01T09:00:00Z" }, true],
    [{ userId: "", syncedAt: null }, false],
    [{ userId: "u1" }, false],
    [{ userId: "u1", syncedAt: "yesterday" }, false],
    [{ userId: "u1", syncedAt: null, email: "a@b.c" }, false],
  ])("%j -> %s", (v, expected) =>
    expect(ok(PlayerAccountSchema, v)).toBe(expected),
  );
});

describe("MeResponseSchema", () => {
  it("accepts signed out and signed in", () => {
    expect(ok(MeResponseSchema, { signedIn: false })).toBe(true);
    expect(ok(MeResponseSchema, meSignedIn())).toBe(true);
  });
  it.each([
    ["an email key", { ...meSignedIn(), email: "a@b.c" }],
    ["a display name", { ...meSignedIn(), name: "Ada" }],
    ["a token", { ...meSignedIn(), token: "t" }],
    ["no methods", { ...meSignedIn(), methods: [] }],
    ["an unknown method", { ...meSignedIn(), methods: ["password"] }],
    ["signed out with extras", { signedIn: false, userId: "u1" }],
    ["no createdAt", { ...meSignedIn(), createdAt: undefined }],
  ])("rejects %s", (_n, v) => expect(ok(MeResponseSchema, v)).toBe(false));
});

describe("link", () => {
  const req = () => ({ sessionId: uuid, history: [dayRecord()] });
  it("accepts a request and a response", () => {
    expect(ok(LinkRequestSchema, req())).toBe(true);
    expect(ok(LinkRequestSchema, { ...req(), history: [] })).toBe(true);
    expect(
      ok(LinkResponseSchema, {
        verifiedDays: 3,
        importedDays: 10,
        alreadyLinked: false,
      }),
    ).toBe(true);
  });
  it("rejects more than HISTORY_DAYS records", () => {
    const history = Array.from({ length: HISTORY_DAYS + 1 }, () => dayRecord());
    expect(ok(LinkRequestSchema, { ...req(), history })).toBe(false);
    expect(ok(LinkRequestSchema, { ...req(), history: history.slice(1) })).toBe(
      true,
    );
  });
  it.each([
    ["a bad session id", { ...req(), sessionId: "abc" }],
    ["a bad record", { ...req(), history: [{ ...dayRecord(), tiers: [] }] }],
    ["an extra key", { ...req(), email: "a@b.c" }],
  ])("rejects %s", (_n, v) => expect(ok(LinkRequestSchema, v)).toBe(false));
  it.each([
    [
      "a negative count",
      { verifiedDays: -1, importedDays: 0, alreadyLinked: false },
    ],
    [
      "a fractional count",
      { verifiedDays: 1.5, importedDays: 0, alreadyLinked: false },
    ],
    ["a missing flag", { verifiedDays: 1, importedDays: 0 }],
  ])("rejects a response with %s", (_n, v) =>
    expect(ok(LinkResponseSchema, v)).toBe(false),
  );
});

describe("sync", () => {
  it("accepts the server copy, empty or full", () => {
    expect(ok(SyncStateResponseSchema, { state: null, updatedAt: null })).toBe(
      true,
    );
    expect(
      ok(SyncStateResponseSchema, {
        state: playerState(),
        updatedAt: "2026-12-02T10:00:00Z",
      }),
    ).toBe(true);
    expect(
      ok(SyncStateResponseSchema, { state: playerState(), updatedAt: "soon" }),
    ).toBe(false);
    expect(
      ok(SyncStateResponseSchema, { state: { version: 2 }, updatedAt: null }),
    ).toBe(false);
  });
  it("accepts a put and rejects a bad one", () => {
    expect(
      ok(SyncPutRequestSchema, { state: playerState(), baseUpdatedAt: null }),
    ).toBe(true);
    expect(
      ok(SyncPutRequestSchema, {
        state: playerState(),
        baseUpdatedAt: "2026-12-02T10:00:00Z",
      }),
    ).toBe(true);
    expect(ok(SyncPutRequestSchema, { state: playerState() })).toBe(false);
    expect(ok(SyncPutRequestSchema, { state: {}, baseUpdatedAt: null })).toBe(
      false,
    );
  });
  it("replies saved or conflict, nothing else", () => {
    expect(
      ok(SyncPutResponseSchema, {
        status: "saved",
        updatedAt: "2026-12-02T10:00:00Z",
      }),
    ).toBe(true);
    expect(
      ok(SyncPutResponseSchema, {
        status: "conflict",
        updatedAt: "2026-12-02T10:00:00Z",
      }),
    ).toBe(true);
    expect(
      ok(SyncPutResponseSchema, {
        status: "merged",
        updatedAt: "2026-12-02T10:00:00Z",
      }),
    ).toBe(false);
    expect(
      ok(SyncPutResponseSchema, { status: "saved", updatedAt: null }),
    ).toBe(false);
    expect(ok(SyncPutResponseSchema, { status: "conflict" })).toBe(false);
  });
});

describe("export and delete", () => {
  const exp = () => ({
    account: { userId: "u_8f3a", createdAt: "2026-12-10T08:00:00Z" },
    methods: ["email"],
    state: playerState(),
    leagues: [
      {
        leagueId: "lg_42",
        name: "Tuesday club",
        nickname: "Ada",
        role: "member",
      },
    ],
    dailyResults: [
      {
        dayId: "2026-12-01",
        tiers: [
          "fine",
          "hall",
          "slop",
          "baseline",
          "emergent",
          "frontier",
          "fine",
        ],
        points: 190,
        verified: true,
      },
    ],
  });
  it("accepts an export, with no server copy too", () => {
    expect(ok(ExportResponseSchema, exp())).toBe(true);
    expect(
      ok(ExportResponseSchema, {
        ...exp(),
        state: null,
        leagues: [],
        dailyResults: [],
      }),
    ).toBe(true);
  });
  it.each([
    [
      "an email key on the account",
      { ...exp(), account: { ...exp().account, email: "a@b.c" } },
    ],
    [
      "an answer on a daily result",
      { ...exp(), dailyResults: [{ ...exp().dailyResults[0], answer: "x" }] },
    ],
    [
      "six tiers",
      {
        ...exp(),
        dailyResults: [{ ...exp().dailyResults[0], tiers: ["fine"] }],
      },
    ],
    [
      "a zero-width nickname",
      { ...exp(), leagues: [{ ...exp().leagues[0], nickname: "A\u200bda" }] },
    ],
    ["no methods", { ...exp(), methods: [] }],
  ])("rejects %s", (_n, v) => expect(ok(ExportResponseSchema, v)).toBe(false));
  it("needs the literal delete", () => {
    expect(ok(DeleteAccountRequestSchema, { confirm: "delete" })).toBe(true);
    expect(ok(DeleteAccountRequestSchema, {})).toBe(false);
    expect(ok(DeleteAccountRequestSchema, { confirm: "DELETE" })).toBe(false);
    expect(ok(DeleteAccountRequestSchema, { confirm: true })).toBe(false);
    expect(
      ok(DeleteAccountRequestSchema, { confirm: "delete", extra: 1 }),
    ).toBe(false);
  });
});

describe("account errors", () => {
  it("is the existing codes plus three", () => {
    expect(AccountErrorCodeSchema.options).toEqual([
      ...ErrorCodeSchema.options,
      "unauthorized",
      "forbidden",
      "conflict",
    ]);
  });
  it("accepts the new codes and rejects unknown ones", () => {
    for (const code of ["unauthorized", "forbidden", "conflict", "internal"])
      expect(
        ok(AccountErrorResponseSchema, { error: { code, message: "no" } }),
      ).toBe(true);
    expect(
      ok(AccountErrorResponseSchema, {
        error: { code: "teapot", message: "no" },
      }),
    ).toBe(false);
    expect(
      ok(AccountErrorResponseSchema, { error: { code: "conflict" } }),
    ).toBe(false);
  });
});

describe("ACCOUNTS_ENABLED", () => {
  it("is declared on the Worker env", () => {
    expect(WorkerEnvSchema.shape.ACCOUNTS_ENABLED).toBeDefined();
  });
});
