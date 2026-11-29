import { describe, expect, it } from "vitest";
import { createLocalStorageAdapter, createMemoryStorage } from "./storage";

describe("storage adapters", () => {
  it("memory adapter stores and removes", () => {
    const s = createMemoryStorage({ a: "1" });
    expect(s.getItem("a")).toBe("1");
    s.setItem("b", "2");
    s.removeItem("a");
    expect(s.getItem("a")).toBeNull();
    expect(s.dump()).toEqual({ b: "2" });
  });
  it("localStorage adapter passes calls through", () => {
    const fake = createMemoryStorage();
    const s = createLocalStorageAdapter(fake);
    s.setItem("k", "v");
    expect(s.getItem("k")).toBe("v");
  });
  it("localStorage adapter turns blocked reads into null and keeps write errors visible", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const s = createLocalStorageAdapter(blocked);
    expect(s.getItem("k")).toBeNull();
    expect(() => s.removeItem("k")).not.toThrow();
    expect(() => s.setItem("k", "v")).toThrow("quota");
  });
});
