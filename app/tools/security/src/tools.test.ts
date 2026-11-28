import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ToolError } from "./report.ts";
import { buildArgs, parseSemgrep, runStatic, type Spawn } from "./semgrep.ts";
import { buildPlan, parseZap, runDast } from "./zap.ts";

const failing = (() => ({
  error: new Error("ENOENT"),
  status: null,
})) as unknown as Spawn;

describe("semgrep", () => {
  it("uses local rules only, with metrics and the version check off", () => {
    const args = buildArgs("/rules", ["web/src"]);
    expect(args).toContain("--metrics=off");
    expect(args).toContain("--disable-version-check");
    expect(
      args.slice(args.indexOf("--config"), args.indexOf("--config") + 2),
    ).toEqual(["--config", "/rules"]);
    expect(args.join(" ")).not.toMatch(/semgrep\.dev|p\/|auto/);
  });

  it("maps results to findings, preferring the rule's own severity", () => {
    const out = JSON.stringify({
      results: [
        {
          check_id: "app.tools.hebbel-eval-or-function",
          path: "web/src/a.ts",
          start: { line: 7 },
          extra: {
            severity: "WARNING",
            message: "eval is bad",
            metadata: { severity: "high", fix: "Remove it" },
          },
        },
        {
          check_id: "x.y",
          path: "b.ts",
          extra: { severity: "INFO", message: "m" },
        },
      ],
      errors: [{ level: "warn", message: "partial parse" }],
    });
    const findings = parseSemgrep(out);
    expect(findings[0]).toEqual({
      severity: "high",
      title: "hebbel-eval-or-function: eval is bad",
      location: "app/web/src/a.ts:7",
      fix: "Remove it",
    });
    expect(findings[1]?.severity).toBe("low");
    expect(findings[1]?.location).toBe("app/b.ts");
  });

  it("fails when the output is not usable or a rule is broken", () => {
    expect(() => parseSemgrep("not json")).toThrow(ToolError);
    expect(() => parseSemgrep("{}")).toThrow(/no results/);
    expect(() =>
      parseSemgrep(
        JSON.stringify({
          results: [],
          errors: [{ level: "error", message: "bad rule" }],
        }),
      ),
    ).toThrow(/bad rule/);
  });

  it("explains a missing Semgrep instead of writing anything", () => {
    expect(() => runStatic({ appDir: "/nowhere", date: "d" }, failing)).toThrow(
      /not installed.*Nothing was written/s,
    );
  });
});

describe("rule files", () => {
  const dir = fileURLToPath(new URL("../semgrep/", import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith(".yaml"));

  it("cover typescript, web and secrets", () => {
    expect(files.sort()).toEqual([
      "secrets.yaml",
      "typescript.yaml",
      "web.yaml",
    ]);
  });

  it("give every rule an id, message, severity, languages, a metadata severity and a fix", () => {
    const ids = new Set<string>();
    for (const file of files) {
      const blocks = readFileSync(join(dir, file), "utf8")
        .split(/^ {2}- id: /m)
        .slice(1);
      expect(blocks.length).toBeGreaterThan(0);
      for (const block of blocks) {
        const id = block.split("\n")[0] ?? "";
        expect(id).toMatch(/^hebbel-[a-z-]+$/);
        expect(ids.has(id)).toBe(false);
        ids.add(id);
        for (const key of [
          "languages:",
          "severity: ",
          "message:",
          "metadata:",
          "fix:",
        ]) {
          expect(block, `${id} lacks ${key}`).toContain(key);
        }
        expect(block, id).toMatch(
          /\n {6}severity: (critical|high|medium|low|info)\n/,
        );
      }
    }
  });
});

describe("zap", () => {
  it("builds a passive-only plan scoped to the target origin", () => {
    const plan = buildPlan("http://localhost:4321/", "/work");
    expect(plan).toContain('urls: ["http://localhost:4321/"]');
    expect(plan).toContain("includePaths:");
    expect(plan).toContain("type: spider");
    expect(plan).toContain("type: passiveScan-wait");
    expect(plan).toContain("traditional-json");
    expect(plan).not.toMatch(/activeScan/);
  });

  it("keeps odd characters in a URL inside one quoted string", () => {
    const plan = buildPlan('http://a.test/?x="\ninjected: true', "/work");
    expect(plan).not.toMatch(/^injected/m);
  });

  it("parses alerts with severity, location, fix", () => {
    const json = JSON.stringify({
      "@version": "2.17.0",
      site: [
        {
          alerts: [
            {
              name: "CSP missing",
              riskcode: "2",
              solution: "<p>Set it.</p><p>Test it.</p>",
              instances: [{ uri: "http://x/a" }, { uri: "http://x/b" }],
            },
            { name: "Info thing", riskcode: "0", instances: [] },
          ],
        },
      ],
    });
    const { findings, version } = parseZap(json);
    expect(version).toBe("2.17.0");
    expect(findings[0]).toEqual({
      severity: "medium",
      title: "CSP missing",
      location: "http://x/a (+1 more)",
      fix: "Set it. Test it.",
    });
    expect(findings[1]?.severity).toBe("info");
    expect(() => parseZap("{}")).toThrow(ToolError);
  });

  it("fails clearly when ZAP is missing or the URL is unreachable", async () => {
    const ctx = { appDir: "/nowhere", date: "d" };
    const base = {
      spawn: failing,
      fetch: (() =>
        Promise.resolve(new Response(""))) as unknown as typeof fetch,
    };
    await expect(
      runDast(ctx, ["http://localhost:1/"], { ...base, zapPath: "/no/zap.sh" }),
    ).rejects.toThrow(/not installed/);
    await expect(
      runDast(ctx, [], { ...base, zapPath: "/no/zap.sh" }),
    ).rejects.toThrow(/Missing URL/);
    const down = (() =>
      Promise.reject(new Error("refused"))) as unknown as typeof fetch;
    await expect(
      runDast(ctx, ["http://localhost:1/"], {
        ...base,
        fetch: down,
        zapPath: fileURLToPath(import.meta.url),
      }),
    ).rejects.toThrow(/Cannot reach.*Nothing was written/s);
  });
});
