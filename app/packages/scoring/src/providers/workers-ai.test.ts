import type { JudgeProvider } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  sampleRequest,
  workersAiGoodReply,
  workersAiObjectReply,
} from "./groq.fixtures";
import { createWorkersAiProvider, type WorkersAiBinding } from "./workers-ai";

const sig = () => new AbortController().signal;
const binding = (run: WorkersAiBinding["run"]): WorkersAiBinding => ({ run });

describe("workers ai provider", () => {
  it("is skipped (null) when the binding is absent", () => {
    expect(createWorkersAiProvider({ model: "m" })).toBeNull();
    expect(createWorkersAiProvider({ ai: null, model: "m" })).toBeNull();
  });

  it("validates string and object replies", async () => {
    for (const reply of [workersAiGoodReply, workersAiObjectReply]) {
      const p = createWorkersAiProvider({
        ai: binding(async () => reply),
        model: "m",
      });
      const r = await p?.judge(sampleRequest, sig());
      expect(r).toMatchObject({ ok: true, provider: "workersAi" });
    }
  });

  it("maps malformed output to invalid_output", async () => {
    const p = createWorkersAiProvider({
      ai: binding(async () => ({ response: "not json at all" })),
      model: "m",
    });
    expect(await p?.judge(sampleRequest, sig())).toMatchObject({
      ok: false,
      failure: { kind: "invalid_output", detail: "reply is not JSON" },
    });
    const missing = createWorkersAiProvider({
      ai: binding(async () => ({})),
      model: "m",
    });
    expect(await missing?.judge(sampleRequest, sig())).toMatchObject({
      ok: false,
      failure: { kind: "invalid_output" },
    });
  });

  it("maps rate limits, aborts and other throws without leaking text", async () => {
    const mk = (err: Error) =>
      createWorkersAiProvider({
        ai: binding(async () => {
          throw err;
        }),
        model: "m",
      }) as JudgeProvider;
    expect(
      await mk(new Error("429 Too Many Requests")).judge(sampleRequest, sig()),
    ).toMatchObject({ ok: false, failure: { kind: "rate_limited" } });
    const abort = new DOMException("x", "AbortError");
    expect(await mk(abort as Error).judge(sampleRequest, sig())).toMatchObject({
      ok: false,
      failure: { kind: "timeout" },
    });
    const r = await mk(new Error(`secret ${sampleRequest.answer}`)).judge(
      sampleRequest,
      sig(),
    );
    expect(r).toMatchObject({
      ok: false,
      failure: { kind: "unavailable", detail: "binding error" },
    });
    expect(JSON.stringify(r)).not.toContain(sampleRequest.answer);
  });
});
