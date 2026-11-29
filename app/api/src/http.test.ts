import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, readJsonBody } from "./http";

const req = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://local/x", { method: "POST", body, headers });

describe("readJsonBody", () => {
  it("reads JSON up to the limit", async () => {
    expect(await readJsonBody(req('{"a":1}'))).toEqual({
      ok: true,
      json: { a: 1 },
    });
  });
  it("rejects a body over the limit and bad JSON", async () => {
    const big = await readJsonBody(req(`"${"x".repeat(MAX_BODY_BYTES)}"`));
    expect(big).toMatchObject({ ok: false, status: 413 });
    expect(await readJsonBody(req("{oops"))).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(
      await readJsonBody(new Request("http://local/x", { method: "POST" })),
    ).toMatchObject({ ok: false, status: 400 });
  });
});
