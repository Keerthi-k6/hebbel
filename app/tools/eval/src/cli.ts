import { mkdirSync, writeFileSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { fileURLToPath } from "node:url";
import { JUDGE_PROMPT_VERSION } from "@hebbel/scoring";
import {
  buildProviders,
  ChainSpecError,
  chainLabel,
  parseChainSpec,
  preflightChain,
} from "./chain-spec";
import {
  type ChainOutcome,
  renderCompareReport,
  resolveCompareChains,
} from "./compare";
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
  /** One full chain spec per `--compare` occurrence, in command-line order. */
  compare: string[];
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
    compare: [],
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
    else if (a === "--compare") args.compare.push(value());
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

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface Io {
  log: (s: string) => void;
  err: (s: string) => void;
  fetch?: typeof fetch;
  now?: () => Date;
  /** Injectable so a test can prove the between-chain gap without waiting. */
  sleep?: (ms: number) => Promise<void>;
}

const stampOf = (d: Date) => d.toISOString().replace(/[-:]/g, "").slice(0, 13);

/**
 * `--compare` mode: every chain runs the same golden set (loaded once), one after another, and
 * one stamped report holds the metrics per chain and a side-by-side table. Exit 0 when every
 * chain passes, 1 when any fails. Spec errors throw ChainSpecError (exit 2 in main).
 */
async function runCompare(
  args: CliArgs,
  env: Record<string, string | undefined>,
  io: Io,
): Promise<number> {
  // --chain and EVAL_JUDGE_CHAIN: --chain is refused here, EVAL_JUDGE_CHAIN is ignored.
  const chains = resolveCompareChains(args.compare, args.chain);
  const built = chains.map((c) => ({
    chain: c,
    providers: buildProviders(c.entries, {
      env,
      ...(io.fetch ? { fetch: io.fetch } : {}),
    }),
  }));
  // Preflight once over the union of groq models, before the first chain starts.
  if (!io.fetch)
    await preflightChain(
      chains.flatMap((c) => c.entries),
      { env },
    );
  const usesGroq = (c: { entries: { provider: string }[] }) =>
    c.entries.some((e) => e.provider === "groq");
  const gapMs =
    args.throttleMs ?? (chains.some(usesGroq) ? GROQ_DEFAULT_THROTTLE_MS : 0);
  const cases = loadGolden(args.golden);
  const sleep = io.sleep ?? defaultSleep;
  const startedAt = (io.now ?? (() => new Date()))();
  const outcomes: ChainOutcome[] = [];
  for (const [i, { chain, providers }] of built.entries()) {
    if (i > 0 && gapMs > 0) await sleep(gapMs);
    const throttleMs =
      args.throttleMs ?? (usesGroq(chain) ? GROQ_DEFAULT_THROTTLE_MS : 0);
    io.log(
      `eval: chain ${i + 1}/${built.length} ${chain.label}: ${cases.length} cases, throttle ${throttleMs} ms`,
    );
    const results = await runCases(cases, {
      providers,
      throttleMs,
      sleep,
      onCase: (n, total) => {
        if (n % 10 === 0 || n === total) io.log(`eval: ${n}/${total}`);
      },
    });
    const summary = summarise(
      results,
      chain.entries.map((e) => e.provider),
    );
    io.log(
      `eval: chain ${i + 1}/${built.length} gate ${summary.passed ? "passed" : "failed"}`,
    );
    outcomes.push({ chain, summary, throttleMs });
  }
  const report = renderCompareReport(outcomes, {
    goldenName: basename(args.golden),
    startedAt,
    promptVersion: JUDGE_PROMPT_VERSION,
    explicitThrottleMs: args.throttleMs,
    gapMs,
  });
  mkdirSync(args.outDir, { recursive: true });
  const file = join(args.outDir, `${stampOf(startedAt)}-compare.md`);
  writeFileSync(file, report);
  io.log(`eval: report written to ${file}`);
  const passed = outcomes.filter((o) => o.summary.passed).length;
  io.log(`eval: compare: ${passed}/${outcomes.length} chains passed the gate`);
  return passed === outcomes.length ? 0 : 1;
}

export async function main(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  io: Io = { log: console.log, err: console.error },
): Promise<number> {
  try {
    const args = parseArgs(argv);
    args.golden = insideRepo(args.golden, "--golden");
    args.outDir = insideRepo(args.outDir, "--out");
    if (args.compare.length > 0) return await runCompare(args, env, io);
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
    const stamp = stampOf(startedAt);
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
