import { describe, expect, it } from "vitest";
import { createGroqProvider } from "./groq";
import {
  groqGoodBody,
  groqMalformedBody,
  groqRateLimitedBody,
  groqWrongShapeBody,
  sampleRequest,
} from "./groq.fixtures";

const env =
  (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env ?? {};
const KEY = "test-key-not-real-0000";
const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
    ...init,
  });
const make = (f: typeof fetch) =>
  createGroqProvider({ apiKey: KEY, model: "m-1", fetch: f });
const sig = () => new AbortController().signal;

describe("groq provider", () => {
  it("returns a validated result and sends JSON mode with the key as bearer", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const p = make(async (url, init) => {
      seen = { url: String(url), init: init ?? {} };
      return json(groqGoodBody);
    });
    const r = await p.judge(sampleRequest, sig());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.output.matchedDisplay).toBe("BERT");
      expect(r.tokens).toEqual({ input: 312, output: 41 });
      expect(r.provider).toBe("groq");
    }
    const body = JSON.parse(String(seen?.init.body));
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.model).toBe("m-1");
    expect(
      ((seen?.init.headers ?? {}) as Record<string, string>).authorization,
    ).toBe(`Bearer ${KEY}`);
  });

  it("maps 429 to rate_limited with retry-after", async () => {
    const p = make(async () =>
      json(groqRateLimitedBody, {
        status: 429,
        headers: { "retry-after": "7" },
      }),
    );
    const r = await p.judge(sampleRequest, sig());
    expect(r).toMatchObject({
      ok: false,
      failure: { kind: "rate_limited", retryAfterSec: 7 },
    });
  });

  it("maps 429 without a usable retry-after", async () => {
    const p = make(async () =>
      json({}, { status: 429, headers: { "retry-after": "soon" } }),
    );
    const r = await p.judge(sampleRequest, sig());
    expect(r).toMatchObject({ ok: false, failure: { kind: "rate_limited" } });
    if (!r.ok) expect(r.failure).not.toHaveProperty("retryAfterSec");
  });

  it("maps other http failures to unavailable", async () => {
    const r = await make(async () => json({}, { status: 503 })).judge(
      sampleRequest,
      sig(),
    );
    expect(r).toMatchObject({
      ok: false,
      failure: { kind: "unavailable", detail: "http 503" },
    });
  });

  it("maps malformed and wrong-shape replies to invalid_output", async () => {
    for (const body of [
      groqMalformedBody,
      groqWrongShapeBody,
      { choices: [] },
    ]) {
      const r = await make(async () => json(body)).judge(sampleRequest, sig());
      expect(r).toMatchObject({
        ok: false,
        failure: { kind: "invalid_output" },
      });
    }
    const notJson = await make(
      async () => new Response("<html>", { status: 200 }),
    ).judge(sampleRequest, sig());
    expect(notJson).toMatchObject({
      ok: false,
      failure: { kind: "invalid_output" },
    });
  });

  it("maps an aborted request to timeout", async () => {
    const ctl = new AbortController();
    const p = make(
      (_url, init) =>
        new Promise((_res, rej) => {
          init?.signal?.addEventListener("abort", () =>
            rej(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const pending = p.judge(sampleRequest, ctl.signal);
    ctl.abort();
    expect(await pending).toMatchObject({
      ok: false,
      failure: { kind: "timeout" },
    });
  });

  it("never leaks the key or request contents into failures", async () => {
    const leaky = make(async () => {
      throw new Error(`boom ${KEY} ${sampleRequest.answer}`);
    });
    const results = [
      await leaky.judge(sampleRequest, sig()),
      await make(async () => json(groqMalformedBody)).judge(
        sampleRequest,
        sig(),
      ),
      await make(async () => json({}, { status: 500 })).judge(
        sampleRequest,
        sig(),
      ),
    ];
    for (const r of results) {
      const text = JSON.stringify(r);
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(sampleRequest.answer);
      expect(text).not.toContain("looks valid");
    }
    expect(results[0]).toMatchObject({
      failure: { kind: "unavailable", detail: "network error" },
    });
  });
});

describe.skipIf(!env.GROQ_API_KEY)("groq live smoke", () => {
  it("answers a real request with a valid shape", async () => {
    const key = env.GROQ_API_KEY ?? "";
    const model = env.GROQ_SMOKE_MODEL ?? "llama-3.1-8b-instant";
    const r = await createGroqProvider({ apiKey: key, model }).judge(
      sampleRequest,
      AbortSignal.timeout(10_000),
    );
    // A rate limit is a valid live answer; anything else must be a good result.
    if (!r.ok) expect(r.failure.kind).toBe("rate_limited");
    else expect(r.output.confidence).toBeGreaterThanOrEqual(0);
  });
});
