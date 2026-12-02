import { describe, expect, it } from "vitest";
import { fakeLab } from "./fakeRenderer";
import { type HandleHost, installHandle } from "./handle";
import { LabController } from "./labController";

describe("test handle", () => {
  it("plays a batch, reads the hook log and the tunnel kind, then goes away", async () => {
    const r = fakeLab();
    const c = new LabController(r, { now: () => 0 });
    const host: HandleHost = {};
    const remove = installHandle(host, c, () => "2d");
    const run = host.__hebbelLab?.playBatch();
    r.finish();
    expect(await run).toBe(true);
    expect(host.__hebbelLab?.hookLog()).toContain("onRouteLaid");
    expect(host.__hebbelLab?.tunnelKind()).toBe("2d");
    remove();
    expect(host.__hebbelLab).toBeUndefined();
  });

  it("reports false when the batch fails, and leaves a newer handle alone", async () => {
    const r = fakeLab();
    r.rejectBatch = new Error("x");
    const c = new LabController(r, { now: () => 0 });
    const host: HandleHost = {};
    const remove = installHandle(host, c, () => null);
    expect(await host.__hebbelLab?.playBatch()).toBe(false);
    const newer = installHandle(host, c, () => null);
    remove();
    expect(host.__hebbelLab).toBeDefined();
    newer();
  });
});
