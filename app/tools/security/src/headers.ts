import { type Finding, type Report, ToolError } from "./report.ts";
import { parseTargetUrl } from "./url.ts";

const HSTS_MIN_SECONDS = 15_552_000; // 180 days

export function parseCsp(value: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of value.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name && !directives.has(name.toLowerCase())) {
      directives.set(name.toLowerCase(), sources);
    }
  }
  return directives;
}

function checkCsp(headers: Headers, url: string): Finding[] {
  const csp = headers.get("content-security-policy");
  const fix = (text: string): string => text;
  if (!csp) {
    const reportOnly = headers.get("content-security-policy-report-only");
    return [
      {
        severity: reportOnly ? "medium" : "high",
        title: reportOnly
          ? "Content-Security-Policy is report-only, so nothing is enforced"
          : "Content-Security-Policy header is missing",
        location: url,
        fix: fix(
          "Send an enforced Content-Security-Policy, for example default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'.",
        ),
      },
    ];
  }
  const findings: Finding[] = [];
  const d = parseCsp(csp);
  const add = (severity: Finding["severity"], title: string, advice: string) =>
    findings.push({ severity, title, location: url, fix: advice });
  const scripts = d.get("script-src") ?? d.get("default-src");
  if (!scripts) {
    add(
      "medium",
      "CSP sets neither script-src nor default-src",
      "Add default-src 'self' or an explicit script-src.",
    );
  } else {
    const hasNonce = scripts.some((s) =>
      /^'(nonce-|sha(256|384|512)-)/.test(s),
    );
    if (scripts.includes("'unsafe-inline'") && !hasNonce) {
      add(
        "high",
        "CSP allows 'unsafe-inline' scripts",
        "Remove 'unsafe-inline'. Use nonces or hashes for the scripts you need.",
      );
    }
    if (scripts.includes("'unsafe-eval'")) {
      add(
        "medium",
        "CSP allows 'unsafe-eval'",
        "Remove 'unsafe-eval' and avoid eval-style code.",
      );
    }
    const broad = scripts.filter((s) =>
      ["*", "https:", "http:", "data:"].includes(s),
    );
    if (broad.length > 0) {
      add(
        "medium",
        `CSP script sources are too broad (${broad.join(" ")})`,
        "List only the origins that serve scripts, or use 'self' with nonces.",
      );
    }
  }
  const defaultSrc = d.get("default-src") ?? [];
  if (!d.has("object-src") && !defaultSrc.includes("'none'")) {
    add("low", "CSP has no object-src 'none'", "Add object-src 'none'.");
  }
  if (!d.has("base-uri")) {
    add("low", "CSP has no base-uri", "Add base-uri 'self' (or 'none').");
  }
  return findings;
}

/** Check one response's headers. HSTS applies to https only. */
export function checkHeaders(
  finalUrl: string,
  headers: Headers,
): { findings: Finding[]; notes: string[] } {
  const url = new URL(finalUrl);
  const findings = checkCsp(headers, finalUrl);
  const notes: string[] = [];
  const add = (severity: Finding["severity"], title: string, fix: string) =>
    findings.push({ severity, title, location: finalUrl, fix });

  const nosniff = headers.get("x-content-type-options");
  if (nosniff?.toLowerCase().trim() !== "nosniff") {
    add(
      "medium",
      nosniff
        ? `X-Content-Type-Options is "${nosniff}", not nosniff`
        : "X-Content-Type-Options header is missing",
      "Send X-Content-Type-Options: nosniff.",
    );
  }

  const referrer = headers.get("referrer-policy");
  if (!referrer) {
    add(
      "low",
      "Referrer-Policy header is missing",
      "Send Referrer-Policy: strict-origin-when-cross-origin, or no-referrer.",
    );
  } else if (/unsafe-url|no-referrer-when-downgrade/i.test(referrer)) {
    add(
      "low",
      `Referrer-Policy "${referrer}" leaks full URLs`,
      "Use strict-origin-when-cross-origin or stricter.",
    );
  }

  const xfo = headers.get("x-frame-options")?.toLowerCase().trim();
  const csp = headers.get("content-security-policy");
  const hasAncestors = csp ? parseCsp(csp).has("frame-ancestors") : false;
  if (!hasAncestors && xfo !== "deny" && xfo !== "sameorigin") {
    add(
      "medium",
      "No frame protection (frame-ancestors or X-Frame-Options)",
      "Add frame-ancestors 'none' to the CSP, or send X-Frame-Options: DENY.",
    );
  }

  if (url.protocol === "https:") {
    const hsts = headers.get("strict-transport-security");
    const maxAge = Number(/max-age=(\d+)/i.exec(hsts ?? "")?.[1]);
    if (!hsts) {
      add(
        "medium",
        "Strict-Transport-Security header is missing",
        "Send Strict-Transport-Security: max-age=31536000; includeSubDomains.",
      );
    } else if (!(maxAge >= HSTS_MIN_SECONDS)) {
      add(
        "low",
        "Strict-Transport-Security max-age is missing or under 180 days",
        "Use max-age=31536000 or more.",
      );
    }
  } else {
    notes.push(
      "Strict-Transport-Security was not checked: the URL is http, not https.",
    );
  }

  if (!headers.get("permissions-policy")) {
    add(
      "low",
      "Permissions-Policy header is missing",
      "Send Permissions-Policy to switch off features the game does not use, for example camera=(), microphone=(), geolocation=().",
    );
  }
  return { findings, notes };
}

export type HeadersContext = { date: string };

export async function runHeaders(
  ctx: HeadersContext,
  args: string[],
  doFetch: typeof fetch = fetch,
): Promise<Report> {
  const url = parseTargetUrl(args[0], "npm run audit:headers -- <url>");
  let response: Response;
  try {
    response = await doFetch(url, { signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    throw new ToolError(
      `Cannot reach ${url} (${error instanceof Error ? error.message : String(error)}). Start the app first. Nothing was written.`,
    );
  }
  const finalUrl = response.url || url;
  const { findings, notes } = checkHeaders(finalUrl, response.headers);
  return {
    tool: "headers",
    date: ctx.date,
    target: finalUrl,
    findings,
    notes: [`HTTP status ${response.status}.`, ...notes],
  };
}
