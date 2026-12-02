import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { JUDGE_PROMPT_VERSION } from "@hebbel/scoring";
import {
  buildProviders,
  ChainSpecError,
  chainLabel,
  parseChainSpec,
  preflightChain,
} from "./chain-spec";
import { FIXTURE_NOTES } from "./fixture-script";
import { GoldenError, loadGolden } from "./golden";
import { summarise } from "./metrics";
import { renderReport } from "./report";
import { runCases } from "./runner";

// Paths come from this file's location, not the working directory.
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..", "..");
export const DEFAULT_GOLDEN = join(REPO, "content", "golden", "v0.jsonl");
export const DEFAULT_OUT_DIR = join(REPO, "ops", "eval");

export interface CliArgs {
  chain: string | null;
  golden: string;
  outDir: string;
  throttleMs: number | null;
}

/** Refuses a path outside the repository root (symlinks are not followed). */
export function insideRepo(path: string, flag: string): string {
  const abs = resolve(path);
  const rel = relative(REPO, abs);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new ChainSpecError(`${flag} must be inside the repository`);
  }
  return abs;
}

export function parseArgs(argv: readonly string[]): CliArgs {
  const args: CliArgs = {
    chain: null,
    golden: DEFAULT_GOLDEN,
    outDir: DEFAULT_OUT_DIR,
    throttleMs: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new ChainSpecError(`${a} needs a value`);
      return v;
    };
    if (a === "--") continue;
    else if (a === "--chain") args.chain = value();
    else if (a === "--golden") args.golden = value();
    else if (a === "--out") args.outDir = value();
    else if (a === "--throttle-ms") {
      const n = Number(value());
      if (!Number.isFinite(n) || n < 0)
        throw new ChainSpecError("--throttle-ms needs a number of 0 or more");
      args.throttleMs = n;
    } else throw new ChainSpecError(`unknown argument ${a}`);
  }
  return args;
}

/** Free-tier Groq allows about 30 requests a minute (estimate), so keep a gap by default. */
const GROQ_DEFAULT_THROTTLE_MS = 2200;

export async function main(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  io: {
    log: (s: string) => void;
    err: (s: string) => void;
    fetch?: typeof fetch;
    now?: () => Date;
  } = { log: console.log, err: console.error },
): Promise<number> {
  try {
    const args = parseArgs(argv);
    args.golden = insideRepo(args.golden, "--golden");
    args.outDir = insideRepo(args.outDir, "--out");
    // --chain, then EVAL_JUDGE_CHAIN, then the fixture so a bare `npm run eval` works offline.
    const spec = args.chain ?? env.EVAL_JUDGE_CHAIN ?? "fixture";
    const entries = parseChainSpec(spec);
    const usesGroq = entries.some((e) => e.provider === "groq");
    const providers = buildProviders(entries, {
      env,
      ...(io.fetch ? { fetch: io.fetch } : {}),
    });
    // Preflight (D-098): catch a retired model in one second, not as a 404 halfway
    // through. It runs on real runs; an injected fetch means a test or a dry run,
    // which supplies its own stub responses (see cli.test.ts) and no model list.
    if (!io.fetch)
      await preflightChain(entries, {
        env,
      });
    const throttleMs =
      args.throttleMs ?? (usesGroq ? GROQ_DEFAULT_THROTTLE_MS : 0);
    const cases = loadGolden(args.golden);
    const label = chainLabel(entries);
    const startedAt = (io.now ?? (() => new Date()))();
    io.log(
      `eval: ${cases.length} cases, chain ${label}, throttle ${throttleMs} ms`,
    );
    const results = await runCases(cases, {
      providers,
      throttleMs,
      onCase: (i, n) => {
        if (i % 10 === 0 || i === n) io.log(`eval: ${i}/${n}`);
      },
    });
    const summary = summarise(
      results,
      entries.map((e) => e.provider),
    );
    const report = renderReport(summary, {
      chain: label,
      goldenName: "v0.jsonl",
      startedAt,
      throttleMs,
      promptVersion: JUDGE_PROMPT_VERSION,
      isFixture: entries.every((e) => e.provider === "fixture"),
      ...(entries.every((e) => e.provider === "fixture")
        ? { notes: FIXTURE_NOTES }
        : {}),
    });
    mkdirSync(args.outDir, { recursive: true });
    const stamp = startedAt.toISOString().replace(/[-:]/g, "").slice(0, 13);
    const file = join(
      args.outDir,
      `${stamp}-${label.replace(/[^a-zA-Z0-9]+/g, "-")}.md`,
    );
    writeFileSync(file, report);
    io.log(`eval: report written to ${file}`);
    for (const m of summary.metrics)
      io.log(`eval: ${m.name}: ${m.value} (${m.status})`);
    io.log(`eval: gate ${summary.passed ? "passed" : "failed"}`);
    return summary.passed ? 0 : 1;
  } catch (e) {
    if (e instanceof ChainSpecError || e instanceof GoldenError) {
      io.err(`eval: ${e.message}`);
      return 2;
    }
    io.err("eval: unexpected failure");
    return 3;
  }
}
