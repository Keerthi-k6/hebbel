import type { JudgeProvider } from "@hebbel/contracts";
import { createGroqProvider } from "@hebbel/scoring/src/providers/groq";
import { createFixtureEvalProvider } from "./fixture-script";

export class ChainSpecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainSpecError";
  }
}

export interface ChainEntry {
  provider: "fixture" | "groq";
  model: string | null;
}

/**
 * Parses a chain spec in the JUDGE_CHAIN format: "fixture" or "groq:<model>", comma separated
 * and tried in order. `workersAi` needs the Cloudflare AI binding, which does not exist in Node,
 * so it is refused loudly instead of skipped.
 */
export function parseChainSpec(spec: string): ChainEntry[] {
  const parts = spec
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new ChainSpecError("empty chain spec");
  return parts.map((part) => {
    const [name, ...rest] = part.split(":");
    const model = rest.join(":").trim();
    if (name === "fixture") {
      if (model)
        throw new ChainSpecError("fixture takes no model, write just: fixture");
      return { provider: "fixture", model: null };
    }
    if (name === "groq") {
      if (!model)
        throw new ChainSpecError("groq needs a model, write: groq:<model>");
      return { provider: "groq", model };
    }
    if (name === "workersAi") {
      throw new ChainSpecError(
        "workersAi needs the Cloudflare AI binding and cannot run in this tool (not run)",
      );
    }
    throw new ChainSpecError(
      `unknown provider "${name}" (use fixture or groq:<model>)`,
    );
  });
}

export interface BuildOptions {
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
}

/** Builds the providers. The Groq key comes from the environment and is never printed. */
export function buildProviders(
  entries: readonly ChainEntry[],
  opts: BuildOptions,
): JudgeProvider[] {
  return entries.map((e) => {
    if (e.provider === "fixture") return createFixtureEvalProvider();
    const apiKey = opts.env.GROQ_API_KEY;
    if (!apiKey) {
      throw new ChainSpecError(
        "GROQ_API_KEY is not set in the environment, so the groq chain cannot run",
      );
    }
    return createGroqProvider({
      apiKey,
      model: e.model ?? "",
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });
  });
}

export const chainLabel = (entries: readonly ChainEntry[]): string =>
  entries
    .map((e) => (e.model ? `${e.provider}:${e.model}` : e.provider))
    .join(",");
