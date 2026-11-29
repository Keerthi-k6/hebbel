export class HttpError extends Error {
  status: number;
  constructor(status: number) {
    super(`model call failed: HTTP ${status}`);
    this.status = status;
  }
}

export type ModelTask = "generate" | "recheck";

export interface ModelRequest {
  task: ModelTask;
  system: string;
  user: string;
}

export interface ModelProvider {
  name: string;
  complete(req: ModelRequest): Promise<string>;
}

/** Working value. Free-tier model; change it in one place. */
export const GROQ_MODEL = "llama-3.3-70b-versatile";

/**
 * Reads the key from the given environment only (never from files).
 * Returns null when there is no key, so callers can stop before generating.
 */
export function providerFromEnv(
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch,
): ModelProvider | null {
  const key = env.GROQ_API_KEY;
  if (!key) return null;
  return {
    name: `groq:${GROQ_MODEL}`,
    async complete(req) {
      const res = await fetchImpl(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model: GROQ_MODEL,
            temperature: req.task === "generate" ? 0.7 : 0,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: req.system },
              { role: "user", content: req.user },
            ],
          }),
        },
      );
      if (!res.ok) throw new HttpError(res.status);
      const body: unknown = await res.json();
      const content = (
        body as { choices?: { message?: { content?: unknown } }[] }
      ).choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new Error("model gave no text");
      return content;
    },
  };
}

/** Deterministic offline provider for tests and dry runs. Never used for real content. */
export function fixtureProvider(
  opts: { supported?: boolean } = {},
): ModelProvider {
  const supported = opts.supported ?? true;
  return {
    name: "fixture",
    async complete(req) {
      if (req.task === "recheck") {
        const ids = [...req.user.matchAll(/^id=(\S+) /gm)].map((m) => m[1]);
        return JSON.stringify({ supported: supported ? ids : [] });
      }
      const prompts = Array.from({ length: 7 }, (_, p) => ({
        text: `Name a fixture thing number ${p + 1}`,
        category: "tools",
        evergreen: true,
        accessible: p < 2,
        explanation: "Fixture explanation.",
        answers: Array.from({ length: 12 }, (_, a) => ({
          display: `Fixture ${p + 1} item ${String.fromCharCode(97 + a)}`,
          aliases: [`fx${p + 1}${String.fromCharCode(97 + a)}`],
          tier: "baseline",
          estShare: 0.05,
          sources: [{ url: "https://example.com/fixture", title: "Fixture" }],
        })),
      }));
      return JSON.stringify({ prompts });
    },
  };
}
