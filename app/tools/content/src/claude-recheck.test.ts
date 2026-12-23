import { describe, expect, it } from "vitest";
import {
  CLAUDE_RECHECK_MODEL,
  claudeRecheckProvider,
  recheckChainToPreflight,
  useClaudeRecheck,
} from "./claude-recheck.ts";
import { RECHECK_MODEL_CHAIN } from "./provider.ts";

const ENV = {
  HOME: "/home/x",
  PATH: "/bin",
  GROQ_API_KEY: "gsk_secret",
  ANTHROPIC_BASE_URL: "https://gateway.example",
  CLAUDE_CONFIG_DIR: "/employer/config",
};

describe("claude recheck (D-123)", () => {
  it("is opt-in and skips the Groq preflight only when selected", () => {
    expect(useClaudeRecheck({})).toBe(false);
    expect(useClaudeRecheck({ HEBBEL_RECHECK: "claude" })).toBe(true);
    expect(recheckChainToPreflight({})).toEqual(RECHECK_MODEL_CHAIN);
    expect(recheckChainToPreflight({ HEBBEL_RECHECK: "claude" })).toEqual([]);
  });

  it("runs the CLI with tools off and passes no key or gateway variable", async () => {
    let seen: {
      args: string[];
      input: string;
      env: Record<string, string>;
    } | null = null;
    const p = claudeRecheckProvider(ENV, async (args, input, env) => {
      if (args[0] === "auth") return '{"loggedIn":true}';
      seen = { args, input, env };
      return '{"supported":["a"]}';
    });
    expect(p.name).toBe(`claude:${CLAUDE_RECHECK_MODEL}`);
    const out = await p.complete({
      task: "recheck",
      system: "SYS",
      user: "USR",
    });
    expect(out).toBe('{"supported":["a"]}');
    const s = seen as unknown as {
      args: string[];
      input: string;
      env: Record<string, string>;
    };
    expect(s.input).toBe("USR");
    expect(s.args).toContain("--tools");
    expect(s.args[s.args.indexOf("--tools") + 1]).toBe("");
    expect(s.args[s.args.indexOf("--system-prompt") + 1]).toBe("SYS");
    expect(Object.keys(s.env).sort()).toEqual(["HOME", "PATH"]);
  });

  it("uses a personal config dir only when the owner names one", async () => {
    let env: Record<string, string> = {};
    const p = claudeRecheckProvider(
      { ...ENV, HEBBEL_CLAUDE_CONFIG_DIR: "/personal" },
      async (a, _i, e) => {
        if (a[0] === "auth") return '{"loggedIn":true}';
        env = e;
        return "{}";
      },
    );
    await p.complete({ task: "recheck", system: "s", user: "u" });
    expect(env.CLAUDE_CONFIG_DIR).toBe("/personal");
  });

  it("inherits only ANTHROPIC_* and the config dir when the owner opts in, never the Groq key", async () => {
    const seen: Record<string, string>[] = [];
    const p = claudeRecheckProvider(
      {
        ...ENV,
        HEBBEL_CLAUDE_INHERIT_ENV: "1",
        CLAUDE_CODE_CHILD_SESSION: "1",
      },
      async (a, _i, e) => {
        seen.push(e);
        return a[0] === "auth" ? '{"loggedIn":true}' : "{}";
      },
    );
    await p.complete({ task: "recheck", system: "s", user: "u" });
    const e = seen[1] as Record<string, string>;
    expect(Object.keys(e).sort()).toEqual([
      "ANTHROPIC_BASE_URL",
      "CLAUDE_CONFIG_DIR",
      "HOME",
      "PATH",
    ]);
    expect(e.GROQ_API_KEY).toBeUndefined();
  });

  it("takes no verdict when the CLI is not logged in", async () => {
    let judged = 0;
    const p = claudeRecheckProvider(ENV, async (args) => {
      if (args[0] === "auth") return '{"loggedIn":false}';
      judged++;
      return '{"supported":[]}';
    });
    await expect(
      p.complete({ task: "recheck", system: "s", user: "u" }),
    ).rejects.toThrow(/not logged in/);
    expect(judged).toBe(0);
    const broken = claudeRecheckProvider(ENV, async () => {
      throw new Error("x");
    });
    await expect(
      broken.complete({ task: "recheck", system: "s", user: "u" }),
    ).rejects.toThrow(/not logged in/);
  });

  it("refuses the generator role and surfaces a failed call", async () => {
    const p = claudeRecheckProvider(ENV, async (args) => {
      if (args[0] === "auth") return '{"loggedIn":true}';
      throw new Error("the Claude recheck call failed");
    });
    await expect(
      p.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toThrow(/only serves the recheck role/);
    await expect(
      p.complete({ task: "recheck", system: "s", user: "u" }),
    ).rejects.toThrow(/call failed/);
  });
});
