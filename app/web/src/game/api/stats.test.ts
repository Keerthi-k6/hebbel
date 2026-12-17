import { SESSION_HEADER } from "@hebbel/contracts";
import { uuid } from "@hebbel/contracts/src/fixtures";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./errors";
import { fetchDayStats } from "./stats";

const OPEN = {
  dayId: "2026-12-01",
  dayClosed: false,
  players: 14,
  estimated: true,
  distribution: [
    { minPoints: 0, maxPoints: 99, count: 3 },
    { minPoints: 300, maxPoints: 399, count: 11 },
  ],
  percentile: 62.4,
};
const CLOSED = {
  ...OPEN,
  dayClosed: true,
  mostCommon: { p1: [{ display: "Python", pct: 31 }] },
};
const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const errBody = (code: string) => ({
  error: { code, message: "x" },
});

const kindOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return (e as ApiError).kind;
  }
  throw new Error("expected an ApiError");
};

describe("fetchDayStats (success)", () => {
  it("parses a 200 open response", async () => {
    const f = vi.fn(async () => json(OPEN));
    const out = await fetchDayStats("2026-12-01", { fetch: f });
    expect(out.dayClosed).toBe(false);
    expect(out.players).toBe(14);
    expect(f).toHaveBeenCalledOnce();
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/stats/2026-12-01");
    expect(init.method).toBe("GET");
  });

  it("parses a 200 closed response with mostCommon", async () => {
    const out = await fetchDayStats("2026-12-01", {
      fetch: async () => json(CLOSED),
    });
    expect(out.dayClosed).toBe(true);
    if (out.dayClosed) expect(out.mostCommon.p1?.[0]?.display).toBe("Python");
  });

  it("keeps a null percentile as null", async () => {
    const out = await fetchDayStats("2026-12-01", {
      fetch: async () => json({ ...OPEN, percentile: null }),
    });
    expect(out.percentile).toBeNull();
  });
});

describe("fetchDayStats (the contract guard)", () => {
  it("fails an open response that carries a mostCommon key as a bad response", async () => {
    const f = vi.fn(async () =>
      json({ ...OPEN, mostCommon: { p1: [{ display: "x", pct: 1 }] } }),
    );
    expect(await kindOf(fetchDayStats("2026-12-01", { fetch: f }))).toBe(
      "bad_response",
    );
    // A bad response is not retried.
    expect(f).toHaveBeenCalledOnce();
  });

  it("fails a body that is not JSON as a bad response", async () => {
    const f = async () => new Response("<html>", { status: 200 });
    expect(await kindOf(fetchDayStats("2026-12-01", { fetch: f }))).toBe(
      "bad_response",
    );
  });
});

describe("fetchDayStats (the session header)", () => {
  const headersOf = (f: ReturnType<typeof vi.fn>) =>
    (f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<
      string,
      string
    >;

  it("sends the header for a valid session id", async () => {
    const f = vi.fn(async () => json(OPEN));
    const sessionId = uuid;
    await fetchDayStats("2026-12-01", { fetch: f, sessionId });
    expect(headersOf(f)[SESSION_HEADER]).toBe(sessionId);
  });

  it("sends no header without an id", async () => {
    const f = vi.fn(async () => json(OPEN));
    await fetchDayStats("2026-12-01", { fetch: f });
    expect(headersOf(f)[SESSION_HEADER]).toBeUndefined();
  });

  it("drops an invalid id instead of sending it", async () => {
    const f = vi.fn(async () => json(OPEN));
    await fetchDayStats("2026-12-01", { fetch: f, sessionId: "not-a-uuid" });
    expect(headersOf(f)[SESSION_HEADER]).toBeUndefined();
  });
});

describe("fetchDayStats (the day id)", () => {
  it.each(["2026-13-01", "../etc", "", "2026-12-01/x"])(
    "never sends %j to the network",
    async (bad) => {
      const f = vi.fn(async () => json(OPEN));
      expect(await kindOf(fetchDayStats(bad, { fetch: f }))).toBe(
        "bad_request",
      );
      expect(f).not.toHaveBeenCalled();
    },
  );
});

describe("fetchDayStats (errors and retries)", () => {
  it("maps a 404 day_not_open, with no retry", async () => {
    const f = vi.fn(async () => json(errBody("day_not_open"), 404));
    expect(await kindOf(fetchDayStats("2026-12-01", { fetch: f }))).toBe(
      "day_not_open",
    );
    expect(f).toHaveBeenCalledOnce();
  });

  it("maps a plain 404 to not_found", async () => {
    const f = async () => json(errBody("not_found"), 404);
    expect(await kindOf(fetchDayStats("2026-12-01", { fetch: f }))).toBe(
      "not_found",
    );
  });

  it("maps a 429 to rate_limited with its retry-after, with no retry", async () => {
    const f = vi.fn(async () =>
      json(errBody("rate_limited"), 429, { "retry-after": "7" }),
    );
    try {
      await fetchDayStats("2026-12-01", { fetch: f });
      throw new Error("expected an error");
    } catch (e) {
      expect((e as ApiError).kind).toBe("rate_limited");
      expect((e as ApiError).retryAfterSec).toBe(7);
    }
    expect(f).toHaveBeenCalledOnce();
  });

  it("maps a 400 to bad_request, with no retry", async () => {
    const f = vi.fn(async () => json(errBody("bad_request"), 400));
    expect(await kindOf(fetchDayStats("2026-12-01", { fetch: f }))).toBe(
      "bad_request",
    );
    expect(f).toHaveBeenCalledOnce();
  });

  it("retries a network failure once, then maps it to network", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("offline");
    });
    expect(await kindOf(fetchDayStats("2026-12-01", { fetch: f }))).toBe(
      "network",
    );
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("retries a 5xx once, then maps it to internal", async () => {
    const f = vi.fn(async () => json(errBody("internal"), 500));
    expect(await kindOf(fetchDayStats("2026-12-01", { fetch: f }))).toBe(
      "internal",
    );
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("returns the retry's result when the first try fails", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json(errBody("internal"), 503))
      .mockResolvedValueOnce(json(OPEN));
    const out = await fetchDayStats("2026-12-01", { fetch: f });
    expect(out.players).toBe(14);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("aborts after the timeout and reports a timed-out network error", async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_res, rej) => {
            init.signal?.addEventListener("abort", () => rej(new Error("a")));
          }),
      );
      const p = fetchDayStats("2026-12-01", {
        fetch: f as unknown as typeof fetch,
        timeoutMs: 50,
      }).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(200);
      const e = await p;
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).kind).toBe("network");
      expect((e as ApiError).timedOut).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
