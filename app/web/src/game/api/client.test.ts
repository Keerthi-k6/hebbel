import { day, uuid } from "@hebbel/contracts/src/fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "./client";
import { ApiError } from "./errors";

const DAY = {
  dayId: "2026-12-01",
  number: 1,
  prompts: day().prompts.map((p) => ({
    id: p.id,
    position: p.position,
    text: p.text,
    category: p.category,
  })),
  timerSeconds: 25,
  contentVersion: "v1",
};
const RARITY = { estimated: false, sharePct: 4, top: [] };
const SCORED = {
  kind: "scored",
  tier: "baseline",
  points: 10,
  weight: 0.3,
  lossFactor: 1,
  display: "Answer 1",
  rarity: RARITY,
  scoredBy: "bank",
  contentVersion: "v1",
};
const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const errBody = (code: string, retryAfterSec?: number) => ({
  error: {
    code,
    message: "x",
    ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
  },
});

function setup(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const f = vi.fn(impl);
  const client = createApiClient({
    sessionId: uuid,
    fetch: f as unknown as typeof fetch,
  });
  return { f, client };
}
const reject = async (p: Promise<unknown>): Promise<ApiError> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return e as ApiError;
  }
  throw new Error("expected a rejection");
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("api client: success", () => {
  it("gets today with a relative path and the session header", async () => {
    const { f, client } = setup(async () => json(DAY));
    const res = await client.getToday();
    expect(res.dayId).toBe("2026-12-01");
    const [url, init] = f.mock.calls[0] ?? [];
    expect(url).toBe("/api/v1/day/today");
    expect(
      ((init as RequestInit).headers as Record<string, string>)[
        "x-hebbel-session"
      ],
    ).toBe(uuid);
  });

  it("gets a day by id", async () => {
    const { f, client } = setup(async () => json(DAY));
    await client.getDay("2026-12-01");
    expect(f.mock.calls[0]?.[0]).toBe("/api/v1/day/2026-12-01");
  });

  it("posts a trimmed answer and parses the response", async () => {
    const { f, client } = setup(async () => json(SCORED));
    const res = await client.answer({
      dayId: "2026-12-01",
      promptId: "2026-12-01-1",
      answer: "  pinecone ",
      attempt: 1,
    });
    expect(res.kind).toBe("scored");
    const init = f.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string).answer).toBe("pinecone");
  });

  it("posts timeout and report, and reads health", async () => {
    const { client } = setup(async (url) => {
      if (url.endsWith("/timeout")) {
        return json({ kind: "signal_lost", rarity: RARITY });
      }
      if (url.endsWith("/report")) return new Response(null, { status: 202 });
      return json({ ok: true, contentVersion: "v1", judge: [] });
    });
    const base = { dayId: "2026-12-01", promptId: "2026-12-01-1" };
    expect((await client.timeout(base)).kind).toBe("signal_lost");
    await expect(
      client.report({ ...base, answer: "x" }),
    ).resolves.toBeUndefined();
    expect((await client.health()).ok).toBe(true);
  });
});

describe("api client: failure paths", () => {
  it("maps 429 with retryAfterSec in the body", async () => {
    const { client } = setup(async () => json(errBody("rate_limited", 7), 429));
    const e = await reject(client.getToday());
    expect(e.kind).toBe("rate_limited");
    expect(e.retryAfterSec).toBe(7);
  });

  it("maps 429 from the Retry-After header when the body has none", async () => {
    const { client } = setup(async () =>
      json(errBody("rate_limited"), 429, { "retry-after": "12" }),
    );
    const e = await reject(client.health());
    expect(e.retryAfterSec).toBe(12);
  });

  it("maps 429 with no Retry-After to rate_limited without a wait", async () => {
    const { f, client } = setup(
      async () => new Response("nope", { status: 429 }),
    );
    const e = await reject(client.getToday());
    expect(e.kind).toBe("rate_limited");
    expect(e.retryAfterSec).toBeUndefined();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("maps a network failure and retries a read once", async () => {
    const { f, client } = setup(async () => {
      throw new TypeError("fetch failed");
    });
    const e = await reject(client.getToday());
    expect(e.kind).toBe("network");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("recovers when the retry of a read succeeds", async () => {
    let n = 0;
    const { f, client } = setup(async () =>
      ++n === 1 ? json(errBody("internal"), 500) : json(DAY),
    );
    expect((await client.getToday()).dayId).toBe("2026-12-01");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("maps a 500 to internal", async () => {
    const { client } = setup(async () => json(errBody("internal"), 500));
    expect((await reject(client.getToday())).kind).toBe("internal");
  });

  it("never retries answer, on a network failure or a 500", async () => {
    const req = {
      dayId: "2026-12-01",
      promptId: "2026-12-01-1",
      answer: "secret guess",
      attempt: 1 as const,
    };
    const a = setup(async () => {
      throw new TypeError("down");
    });
    expect((await reject(a.client.answer(req))).kind).toBe("network");
    expect(a.f).toHaveBeenCalledTimes(1);
    const b = setup(async () => json(errBody("internal"), 500));
    expect((await reject(b.client.answer(req))).kind).toBe("internal");
    expect(b.f).toHaveBeenCalledTimes(1);
  });

  it("maps a malformed JSON body to bad_response", async () => {
    const { client } = setup(
      async () => new Response("{oops", { status: 200 }),
    );
    expect((await reject(client.getToday())).kind).toBe("bad_response");
  });

  it("maps a schema mismatch to bad_response", async () => {
    const { client } = setup(async () => json({ ...SCORED, extra: 1 }));
    const e = await reject(
      client.answer({
        dayId: "2026-12-01",
        promptId: "2026-12-01-1",
        answer: "a",
        attempt: 1,
      }),
    );
    expect(e.kind).toBe("bad_response");
  });

  it("maps 404 codes", async () => {
    const a = setup(async () => json(errBody("day_not_open"), 404));
    expect((await reject(a.client.getDay("2026-12-02"))).kind).toBe(
      "day_not_open",
    );
    const b = setup(async () => json(errBody("not_found"), 404));
    expect((await reject(b.client.getDay("2026-12-02"))).kind).toBe(
      "not_found",
    );
  });

  it("maps 400 to bad_request", async () => {
    const { client } = setup(async () => json(errBody("bad_request"), 400));
    const e = await reject(
      client.timeout({ dayId: "2026-12-01", promptId: "p" }),
    );
    expect(e.kind).toBe("bad_request");
  });

  it("rejects a bad request before sending, without echoing the answer", async () => {
    const { f, client } = setup(async () => json(SCORED));
    const e = await reject(
      client.answer({
        dayId: "2026-12-01",
        promptId: "p",
        answer: "   ",
        attempt: 1,
      }),
    );
    expect(e.kind).toBe("bad_request");
    expect(f).not.toHaveBeenCalled();
    const bad = await reject(client.getDay("../../etc"));
    expect(bad.kind).toBe("bad_request");
    expect(f).not.toHaveBeenCalled();
  });

  it("keeps the answer text out of errors and logs", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map(
      (m) => vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const { client } = setup(async () => json(errBody("internal"), 500));
    const e = await reject(
      client.answer({
        dayId: "2026-12-01",
        promptId: "2026-12-01-1",
        answer: "pinecone-xyz",
        attempt: 1,
      }),
    );
    expect(JSON.stringify(e) + e.message + String(e.stack)).not.toContain(
      "pinecone-xyz",
    );
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it("times out after 10 seconds as a network error", async () => {
    vi.useFakeTimers();
    const { client } = setup(
      (_url, init) =>
        new Promise((_res, rej) => {
          init.signal?.addEventListener("abort", () =>
            rej(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const p = reject(
      client.answer({
        dayId: "2026-12-01",
        promptId: "2026-12-01-1",
        answer: "a",
        attempt: 1,
      }),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    const e = await p;
    expect(e.kind).toBe("network");
    expect(e.timedOut).toBe(true);
  });

  it("refuses to send with a bad session id", async () => {
    const f = vi.fn();
    const client = createApiClient({
      sessionId: "nope",
      fetch: f as unknown as typeof fetch,
    });
    expect((await reject(client.getToday())).kind).toBe("bad_request");
    expect(f).not.toHaveBeenCalled();
  });
});
