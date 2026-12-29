import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { suspectUrls } from "./fill.ts";
import { dropSuspectSources } from "./generate.ts";
import { dirs } from "./paths.ts";
import { testDay, tmpRoot } from "./testkit.ts";
import type { VerifyReport } from "./verify.ts";

const BAD = "https://example.com/bad-page";

describe("dropSuspectSources (D-124)", () => {
  it("strips a suspect url from an answer that keeps another source", () => {
    const root = tmpRoot();
    const day = testDay();
    const answer = day.prompts[0]?.answers[0];
    if (!answer) throw new Error("fixture has no answer");
    answer.sources = [...answer.sources, { url: BAD }];
    const res = dropSuspectSources(root, day, [BAD]);
    expect(res.stripped).toBe(1);
    expect(res.dropped).toBe(0);
    expect(
      res.day.prompts[0]?.answers[0]?.sources.map((s) => s.url),
    ).not.toContain(BAD);
    const d = dirs(root);
    const written = JSON.parse(
      readFileSync(`${d.stagingDays}/${day.dayId}.json`, "utf8"),
    );
    expect(JSON.stringify(written)).not.toContain(BAD);
  });

  it("drops an answer whose only source is the suspect page", () => {
    const root = tmpRoot();
    const day = testDay();
    const before = day.prompts[0]?.answers.length ?? 0;
    const answer = day.prompts[0]?.answers[0];
    if (!answer) throw new Error("fixture has no answer");
    answer.sources = [{ url: BAD }];
    const res = dropSuspectSources(root, day, [BAD]);
    expect(res.dropped).toBe(1);
    expect(res.day.prompts[0]?.answers).toHaveLength(before - 1);
  });

  it("changes nothing and writes nothing when no answer cites the url", () => {
    const root = tmpRoot();
    const day = testDay();
    const res = dropSuspectSources(root, day, [BAD]);
    expect(res).toMatchObject({ dropped: 0, stripped: 0 });
    expect(res.day).toBe(day);
    expect(existsSync(`${dirs(root).stagingDays}/${day.dayId}.json`)).toBe(
      false,
    );
  });
});

describe("suspectUrls (D-124)", () => {
  const report = (issues: { code: string; message: string }[]) =>
    ({ issues }) as unknown as VerifyReport;

  it("reads the flagged url from each injection_suspected issue, once", () => {
    const msg = `source looks like it carries instructions: ${BAD}`;
    expect(
      suspectUrls(
        report([
          { code: "injection_suspected", message: msg },
          { code: "injection_suspected", message: msg },
          {
            code: "too_few_valid_answers",
            message: "11 valid answers, need 12",
          },
        ]),
      ),
    ).toEqual([BAD]);
  });

  it("is empty when no issue is an injection flag", () => {
    expect(
      suspectUrls(report([{ code: "too_few_valid_answers", message: "x" }])),
    ).toEqual([]);
  });
});
