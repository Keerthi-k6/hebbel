import { afterEach, describe, expect, it, vi } from "vitest";
import {
  KEYCHAIN_ACCOUNT,
  KEYCHAIN_SERVICE,
  main,
  readKeychainKey,
  SETUP_COMMAND,
} from "./keychain-run.mjs";

// A fake key shape, only used to prove that it never reaches the output.
const KEY = "test-key-not-real-0002";

/** A fake `security` runner: scripted replies, never the real Keychain. */
const fakeRunner = (replies) => {
  const calls = [];
  return {
    calls,
    runner: async (args) => {
      calls.push(args);
      const reply = replies.shift();
      if (reply === undefined) throw new Error("no fake security reply left");
      return reply;
    },
  };
};

/** A fake spawn that records the command and the environment it was given. */
const fakeSpawn = (exitCode = 0) => {
  const calls = [];
  const spawnImpl = (command, args, opts) => {
    calls.push({ command, args, env: opts.env });
    return {
      on(event, cb) {
        if (event === "close") queueMicrotask(() => cb(exitCode));
        return undefined;
      },
    };
  };
  return { calls, spawnImpl };
};

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.GROQ_API_KEY;
});

describe("readKeychainKey", () => {
  it("asks security for the named item with -w and returns the key", async () => {
    const f = fakeRunner([{ status: 0, stdout: `${KEY}\n`, stderr: "" }]);
    const read = await readKeychainKey(f.runner);
    expect(read).toEqual({ ok: true, key: KEY });
    expect(f.calls[0]).toEqual([
      "find-generic-password",
      "-s",
      KEYCHAIN_SERVICE,
      "-a",
      KEYCHAIN_ACCOUNT,
      "-w",
    ]);
  });

  it("reports a missing item without leaking anything", async () => {
    const f = fakeRunner([
      {
        status: 44,
        stdout: "",
        stderr:
          "security: SecKeychainSearch: The specified item could not be found in the keychain.",
      },
    ]);
    const read = await readKeychainKey(f.runner);
    expect(read.ok).toBe(false);
    expect(read.detail).toContain("could not be found");
  });
});

describe("keychain-run main", () => {
  it("passes the Keychain key into the child environment only, and never prints it", async () => {
    const printed = [];
    vi.spyOn(console, "log").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    vi.spyOn(console, "error").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    const f = fakeRunner([{ status: 0, stdout: `${KEY}\n`, stderr: "" }]);
    const s = fakeSpawn(0);
    const code = await main(["echo", "hello"], {
      securityRunner: f.runner,
      spawnImpl: s.spawnImpl,
    });
    expect(code).toBe(0);
    expect(s.calls[0]?.command).toBe("echo");
    expect(s.calls[0]?.args).toEqual(["hello"]);
    expect(s.calls[0]?.env.GROQ_API_KEY).toBe(KEY);
    expect(printed.join("\n")).not.toContain(KEY);
  });

  it("prints the exact one-time setup when the item is missing and no key is in the environment", async () => {
    const printed = [];
    vi.spyOn(console, "log").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    vi.spyOn(console, "error").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    const f = fakeRunner([{ status: 44, stdout: "", stderr: "not found" }]);
    const s = fakeSpawn(0);
    const code = await main(["npm", "run", "content:run"], {
      securityRunner: f.runner,
      spawnImpl: s.spawnImpl,
    });
    expect(code).toBe(1);
    expect(s.calls).toHaveLength(0);
    const text = printed.join("\n");
    expect(text).toContain(SETUP_COMMAND);
    expect(text).toContain("hides what you type");
    expect(text).not.toContain(KEY);
  });

  it("keeps the key-in-environment path working when the item is missing", async () => {
    const printed = [];
    vi.spyOn(console, "log").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    vi.spyOn(console, "error").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    process.env.GROQ_API_KEY = KEY;
    const f = fakeRunner([{ status: 44, stdout: "", stderr: "not found" }]);
    const s = fakeSpawn(3);
    const code = await main(["npm", "run", "content:run"], {
      securityRunner: f.runner,
      spawnImpl: s.spawnImpl,
    });
    expect(code).toBe(3);
    expect(s.calls[0]?.env.GROQ_API_KEY).toBe(KEY);
    expect(printed.join("\n")).toContain("already in the environment");
  });

  it("fails with the usage line when no command is given", async () => {
    const printed = [];
    vi.spyOn(console, "error").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    const f = fakeRunner([{ status: 0, stdout: KEY, stderr: "" }]);
    const s = fakeSpawn(0);
    const code = await main([], {
      securityRunner: f.runner,
      spawnImpl: s.spawnImpl,
    });
    expect(code).toBe(2);
    expect(s.calls).toHaveLength(0);
    expect(printed.join("\n")).toContain("usage:");
  });

  it("reports a child that cannot start without leaking the key", async () => {
    const printed = [];
    vi.spyOn(console, "error").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    const f = fakeRunner([{ status: 0, stdout: KEY, stderr: "" }]);
    const spawnImpl = () => ({
      on(event, cb) {
        if (event === "error")
          queueMicrotask(() => cb(new Error("spawn ENOENT")));
        return undefined;
      },
    });
    const code = await main(["no-such-command"], {
      securityRunner: f.runner,
      spawnImpl,
    });
    expect(code).toBe(127);
    expect(printed.join("\n")).toContain("could not start");
    expect(printed.join("\n")).not.toContain(KEY);
  });
});
