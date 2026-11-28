import { describe, expect, it } from "vitest";
import { checkHeaders, parseCsp, runHeaders } from "./headers.ts";
import { ToolError } from "./report.ts";

const GOOD = {
  "content-security-policy":
    "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "permissions-policy": "camera=()",
};
const titles = (url: string, h: Record<string, string>) =>
  checkHeaders(url, new Headers(h)).findings.map((f) => f.title);

describe("checkHeaders", () => {
  it("passes a fully hardened https response", () => {
    expect(titles("https://example.test/", GOOD)).toEqual([]);
  });

  it("flags every missing header as a high or lower finding", () => {
    const { findings } = checkHeaders("https://example.test/", new Headers());
    expect(
      findings.find((f) => f.title.includes("Content-Security-Policy"))
        ?.severity,
    ).toBe("high");
    const all = findings.map((f) => f.title).join("\n");
    for (const name of [
      "X-Content-Type-Options",
      "Referrer-Policy",
      "frame protection",
      "Strict-Transport-Security",
      "Permissions-Policy",
    ]) {
      expect(all).toContain(name);
    }
  });

  it("skips HSTS on http and says so", () => {
    const result = checkHeaders("http://localhost:4321/", new Headers(GOOD));
    expect(result.findings).toEqual([]);
    expect(result.notes.join(" ")).toContain("not checked");
  });

  it("flags weak CSP values", () => {
    const weak = {
      ...GOOD,
      "content-security-policy":
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
    };
    const found = titles("https://example.test/", weak).join("\n");
    expect(found).toContain("'unsafe-inline'");
    expect(found).toContain("'unsafe-eval'");
    expect(found).toContain("too broad");
    expect(found).toContain("object-src");
    expect(found).toContain("base-uri");
  });

  it("accepts unsafe-inline next to a nonce, and X-Frame-Options instead of frame-ancestors", () => {
    const h = {
      ...GOOD,
      "content-security-policy":
        "default-src 'self'; script-src 'nonce-abc' 'unsafe-inline'; object-src 'none'; base-uri 'self'",
      "x-frame-options": "DENY",
    };
    expect(titles("https://example.test/", h)).toEqual([]);
  });

  it("treats report-only CSP as not enforced", () => {
    const { "content-security-policy": _drop, ...rest } = GOOD;
    const found = checkHeaders(
      "https://example.test/",
      new Headers({
        ...rest,
        "content-security-policy-report-only": "default-src 'self'",
      }),
    ).findings;
    expect(found.find((f) => f.title.includes("report-only"))?.severity).toBe(
      "medium",
    );
  });

  it("flags a short HSTS max-age and a leaky referrer policy", () => {
    const h = {
      ...GOOD,
      "strict-transport-security": "max-age=60",
      "referrer-policy": "unsafe-url",
    };
    const found = titles("https://example.test/", h).join("\n");
    expect(found).toContain("max-age");
    expect(found).toContain("leaks");
  });

  it("parses CSP directives", () => {
    expect(
      parseCsp("default-src 'self'; img-src data:").get("img-src"),
    ).toEqual(["data:"]);
  });
});

describe("runHeaders", () => {
  it("fails with a clear message and no report when the URL is unreachable", async () => {
    const down = (() =>
      Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
    await expect(
      runHeaders({ date: "d" }, ["http://localhost:1/"], down),
    ).rejects.toThrow(/Cannot reach .*Nothing was written/);
  });

  it("rejects a missing or non-http URL", async () => {
    await expect(runHeaders({ date: "d" }, [])).rejects.toBeInstanceOf(
      ToolError,
    );
    await expect(
      runHeaders({ date: "d" }, ["file:///etc/passwd"]),
    ).rejects.toThrow(/http/);
  });

  it("builds a report from a response", async () => {
    const ok = (() =>
      Promise.resolve(
        new Response("", { headers: GOOD }),
      )) as unknown as typeof fetch;
    const report = await runHeaders(
      { date: "2026-11-28" },
      ["https://example.test/"],
      ok,
    );
    expect(report.tool).toBe("headers");
    expect(report.findings).toEqual([]);
  });
});
