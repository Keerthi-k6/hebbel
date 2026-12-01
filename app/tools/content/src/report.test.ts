import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseReport, sealReport } from "./report.ts";
import type { VerdictValue, VerifyReport } from "./verify.ts";

type ReportBody = Omit<VerifyReport, "seal">;

const body = (
  verdicts: Record<string, VerdictValue> | undefined,
): ReportBody => ({
  dayId: "2026-12-01",
  contentVersion: "habc123",
  contentHash: "abc123",
  passed: true,
  providers: ["groq:qwen/qwen3.8-27b"],
  validAnswers: { "2026-12-01-1": 12 },
  issues: [],
  dropped: [],
  loadedPages: { "2026-12-01-1": ["https://example.com/source"] },
  ...(verdicts === undefined ? {} : { verdicts }),
  verifiedAt: "2026-12-01T00:00:00.000Z",
});

describe("verdict cache in the sealed report (D-116)", () => {
  it("round-trips a report whose seal covers the verdicts", () => {
    const b = body({ "2026-12-01-1/a1/deadbeef": "supported" });
    const report: VerifyReport = { ...b, seal: sealReport(b) } as VerifyReport;
    expect(parseReport(JSON.parse(JSON.stringify(report)))).toEqual(report);
  });

  it("rejects an edited verdict cache", () => {
    const b = body({ "2026-12-01-1/a1/deadbeef": "supported" });
    const report = { ...b, seal: sealReport(b) } as VerifyReport;
    const tampered = JSON.parse(JSON.stringify(report)) as VerifyReport;
    tampered.verdicts = { "2026-12-01-1/a1/deadbeef": "unsupported" };
    expect(() => parseReport(tampered)).toThrow(/edited after verify/);
  });

  it("rejects a verdict value outside the two states", () => {
    // "maybe" is not a verdict the verify writes; the cast through unknown
    // simulates a hand-edited file reaching the parser
    const b = body({
      "2026-12-01-1/a1/deadbeef": "maybe" as unknown as VerdictValue,
    });
    const report = { ...b, seal: sealReport(b) } as unknown;
    expect(() => parseReport(report)).toThrow(/report.verdicts must map/);
  });

  it("fails the seal of an older report written before the field, so the day is verified again", () => {
    // a report sealed before the verdicts field existed hashes ten fields;
    // the current seal hashes eleven, so such an old file no longer parses
    // as current and the day is verified again (the loadedPages precedent)
    const b = body(undefined);
    const oldSeal = createHash("sha256")
      .update(
        JSON.stringify([
          b.dayId,
          b.contentVersion,
          b.contentHash,
          b.passed,
          b.providers,
          b.validAnswers,
          b.issues,
          b.dropped,
          b.loadedPages,
          b.verifiedAt,
        ]),
      )
      .digest("hex");
    const old = { ...b, seal: oldSeal } as unknown as VerifyReport;
    expect(() => parseReport(old)).toThrow(/edited after verify/);
  });
});
