import { describe, expect, it } from "vitest";
import {
  assertDemoGuard,
  DEMO_LINE,
  DEMO_MARKER,
  demoBasePath,
  isStaticDemo,
  withBasePath,
} from "./demo";

describe("isStaticDemo", () => {
  it("is on only for the exact flag value", () => {
    expect(isStaticDemo({ PUBLIC_STATIC_DEMO: "1" })).toBe(true);
  });
  it("stays off for anything else (failure path)", () => {
    for (const v of ["", "0", "true", "1 ", " 1", "one"]) {
      expect(isStaticDemo({ PUBLIC_STATIC_DEMO: v })).toBe(false);
    }
    expect(isStaticDemo({})).toBe(false);
    expect(isStaticDemo({ PUBLIC_STATIC_DEMO: 1 })).toBe(false);
  });
});

describe("demoBasePath", () => {
  it("defaults to /", () => {
    expect(demoBasePath({})).toBe("/");
    expect(demoBasePath({ PUBLIC_BASE_PATH: "" })).toBe("/");
    expect(demoBasePath({ PUBLIC_BASE_PATH: "/" })).toBe("/");
    expect(demoBasePath({ PUBLIC_BASE_PATH: "  " })).toBe("/");
  });
  it("normalises to a leading and trailing slash", () => {
    expect(demoBasePath({ PUBLIC_BASE_PATH: "/fly-through-demo/" })).toBe(
      "/fly-through-demo/",
    );
    expect(demoBasePath({ PUBLIC_BASE_PATH: "fly-through-demo" })).toBe(
      "/fly-through-demo/",
    );
    expect(demoBasePath({ PUBLIC_BASE_PATH: "fly-through-demo//" })).toBe(
      "/fly-through-demo/",
    );
    expect(demoBasePath({ PUBLIC_BASE_PATH: " /a/b " })).toBe("/a/b/");
  });
  it("collapses a slash-only value to / (failure path)", () => {
    expect(demoBasePath({ PUBLIC_BASE_PATH: "///" })).toBe("/");
  });
});

describe("withBasePath", () => {
  it("keeps paths unchanged on /", () => {
    expect(withBasePath("/", "/how-to-play/")).toBe("/how-to-play/");
    expect(withBasePath("/", "/")).toBe("/");
  });
  it("prefixes the base without doubling slashes", () => {
    expect(withBasePath("/fly-through-demo/", "/how-to-play/")).toBe(
      "/fly-through-demo/how-to-play/",
    );
    expect(withBasePath("/fly-through-demo", "/")).toBe("/fly-through-demo/");
    expect(withBasePath("/fly-through-demo/", "about/")).toBe(
      "/fly-through-demo/about/",
    );
  });
});

describe("demo line and marker", () => {
  it("uses the exact pinned copy", () => {
    expect(DEMO_LINE).toBe(
      "This is a demo with sample prompts. Your scores stay on this device.",
    );
  });
  it("has a marker that names the demo build", () => {
    expect(DEMO_MARKER).toBe("__HEBBEL_STATIC_DEMO__");
  });
});

describe("assertDemoGuard", () => {
  it("passes for the demo alone and for an indexable site alone", () => {
    expect(() => assertDemoGuard({ PUBLIC_STATIC_DEMO: "1" })).not.toThrow();
    expect(() =>
      assertDemoGuard({ PUBLIC_SITE_INDEXABLE: "true" }),
    ).not.toThrow();
  });
  it("throws when the demo is combined with an indexable site (failure path)", () => {
    expect(() =>
      assertDemoGuard({
        PUBLIC_STATIC_DEMO: "1",
        PUBLIC_SITE_INDEXABLE: "true",
      }),
    ).toThrow(/PUBLIC_SITE_INDEXABLE/);
  });
  it("a non-true indexable value does not arm the guard", () => {
    expect(() =>
      assertDemoGuard({
        PUBLIC_STATIC_DEMO: "1",
        PUBLIC_SITE_INDEXABLE: "1",
      }),
    ).not.toThrow();
  });
});
