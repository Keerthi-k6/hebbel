import { SessionIdSchema } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { makeSessionId } from "./session-id";

// A source with no randomUUID and no subtle: what an http:// phone gives us.
function stub(fill: (b: Uint8Array) => void) {
  return {
    getRandomValues<T extends ArrayBufferView | null>(a: T): T {
      fill(a as unknown as Uint8Array);
      return a;
    },
  };
}

describe("makeSessionId", () => {
  it("passes the contract uuid check with a source that has no randomUUID", () => {
    let n = 0;
    const src = stub((b) => {
      for (let i = 0; i < b.length; i++) {
        n += 37;
        b[i] = n & 0xff;
      }
    });
    const id = makeSessionId(src);
    expect(SessionIdSchema.safeParse(id).success).toBe(true);
    expect(id[14]).toBe("4");
    expect("89ab").toContain(id[19] ?? "");
  });

  it("sets the version and variant bits even for all-ones and all-zero input", () => {
    for (const v of [0x00, 0xff]) {
      const id = makeSessionId(stub((b) => b.fill(v)));
      expect(SessionIdSchema.safeParse(id).success).toBe(true);
    }
  });

  it("returns different ids on two calls with the real crypto", () => {
    expect(makeSessionId()).not.toBe(makeSessionId());
  });

  it("fails loudly when there is no random source", () => {
    expect(() => makeSessionId(undefined as never)).not.toThrow();
    expect(() => makeSessionId({} as never)).toThrow();
  });
});
