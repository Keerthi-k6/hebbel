import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The root content:* aliases call the workspace script through a second `npm run`.
 * Without a trailing `--` that second npm swallows every flag (--fixture, --from,
 * --days, --approved-by), so the documented owner commands silently lose their
 * arguments (found in the P1-115 dry run).
 */

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("content:* aliases forward flags", () => {
  it("ends every alias with -- so the inner npm passes arguments through", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(appRoot, "package.json"), "utf8"),
    ) as { scripts?: Record<string, string> };
    for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
      if (!name.startsWith("content:")) continue;
      expect(cmd.endsWith(" --"), `${name} must end with " --"`).toBe(true);
    }
  });

  it("passes --approved-by through the root alias to the CLI", () => {
    // publish refuses before touching disk: a forwarded flag reaches the day-id
    // check ("not a valid day id"); a lost flag dies earlier on the approval gate.
    let out = "";
    try {
      execFileSync(
        "npm",
        ["run", "content:publish", "--", "not-a-day", "--approved-by", "ci"],
        { cwd: appRoot, encoding: "utf8", timeout: 30_000 },
      );
    } catch (e) {
      out = String((e as { stdout?: string }).stdout ?? "");
      out += String((e as { stderr?: string }).stderr ?? "");
    }
    expect(out).toContain("not a valid day id");
    expect(out).not.toContain("owner approval required");
  }, 60_000); // spawning npm under a fully parallel test run is slow (estimate: a few seconds)
});
