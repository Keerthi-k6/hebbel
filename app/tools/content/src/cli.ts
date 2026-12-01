import { existsSync, readdirSync } from "node:fs";
import { type Day, DaySchema } from "@hebbel/contracts";
import { bankPublished } from "./bank.ts";
import { writeBankSql } from "./bank-sql.ts";
import { generate, rangeFor } from "./generate.ts";
import { ContentError, defaultRoot, dirs, readJson } from "./paths.ts";
import {
  fixtureProvider,
  GENERATE_MODEL,
  preflightModels,
  providerFromEnv,
  RECHECK_MODEL,
} from "./provider.ts";
import { publishDay } from "./publish.ts";
import { type Extract, runReader } from "./reader.ts";
import {
  DUPLICATE_WINDOW_DAYS,
  onlyDay,
  pendingDays,
  RecheckUnavailableError,
  verifyBatch,
} from "./verify.ts";

const [command, ...args] = process.argv.slice(2);

function flag(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

function loadDays(dir: string): Day[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => DaySchema.parse(readJson(`${dir}/${f}`)));
}

async function main(): Promise<number> {
  const root = defaultRoot;
  const d = dirs(root);
  switch (command) {
    case "generate": {
      const provider = providerFromEnv(process.env);
      if (!provider) {
        console.error(
          "No model key (GROQ_API_KEY) in the environment. Stopping before generating; nothing written. (Q4 is open.)",
        );
        return 1;
      }
      // Preflight (D-098): catch a retired model in one second, not as a 404 halfway through.
      await preflightModels(process.env, [GENERATE_MODEL]);
      // --only <dayId> (D-107): draft just the named day, so it can be tried
      // before the batch.
      const range = rangeFor(
        flag("from") ?? new Date().toISOString().slice(0, 10),
        Number(flag("days") ?? "14"),
        flag("only"),
      );
      const files = await generate(root, {
        provider,
        from: range.from,
        days: range.days,
        firstNumber: Number(flag("number") ?? "1"),
        // Resumable run (D-102): staged days are skipped unless --force.
        force: args.includes("--force"),
      });
      console.log(`drafted ${files.length} days into content/staging/days/`);
      return 0;
    }
    case "verify": {
      // --only <dayId> (D-107): verify just the named day; it must be staged.
      const batch = onlyDay(loadDays(d.stagingDays), flag("only"));
      if (batch.length === 0) {
        console.error(
          "No staged days to verify (content/staging/days/ is empty). Failing on purpose.",
        );
        return 1;
      }
      const useFixture = args.includes("--fixture");
      const recheck = useFixture
        ? fixtureProvider()
        : providerFromEnv(process.env, { task: "recheck" });
      if (!recheck) {
        console.error(
          "No model key for the second-model check. Failing closed; use --fixture for a dry run.",
        );
        return 1;
      }
      if (!useFixture) await preflightModels(process.env, [RECHECK_MODEL]);
      // Resumable run (D-103): a day whose report is current is skipped unless
      // --force, and the reader only fetches sources for the days still to do.
      const force = args.includes("--force");
      const { pending, skipped } = pendingDays(batch, d.stagingReports, force);
      for (const day of skipped)
        console.log(
          `${day.dayId}: report is current; skipping (use --force to reverify)`,
        );
      const urls = pending.flatMap((day) =>
        day.prompts.flatMap((p) =>
          p.answers.flatMap((a) => a.sources.map((s) => s.url)),
        ),
      );
      const extracts =
        pending.length > 0
          ? await runReader(root, urls, `verify-${Date.now()}`)
          : new Map<string, Extract>();
      const history = [...loadDays(d.days), ...batch];
      try {
        const result = await verifyBatch(
          pending,
          { extracts, recheck, history },
          { stagingDir: d.staging, reportsDir: d.stagingReports },
        );
        console.log(`window: ${DUPLICATE_WINDOW_DAYS} days`);
        return result.failed === 0 ? 0 : 1;
      } catch (e) {
        // A rate limit or network failure that survived the provider's retries
        // stops the run with the resume time; it is never a per-day failure.
        if (e instanceof RecheckUnavailableError) {
          console.error(e.message);
          return 1;
        }
        throw e;
      }
    }
    case "bank": {
      // banks only days the owner has approved and published
      for (const path of bankPublished(root))
        console.log(`bank written: ${path}`);
      return 0;
    }
    case "bank-sql": {
      // renders content/bank/*.json into one SQL file for wrangler d1 execute
      console.log(`bank sql written: ${writeBankSql(root)}`);
      return 0;
    }
    case "publish": {
      const dayId = args.find((a) => !a.startsWith("--"));
      if (!dayId)
        throw new ContentError(
          "usage: content:publish <dayId> --approved-by <name>",
        );
      console.log(publishDay(root, { dayId, approvedBy: flag("approved-by") }));
      return 0;
    }
    default:
      console.error(
        "usage: cli.ts generate|verify|bank|bank-sql|publish (--only <dayId> restricts generate or verify to one day)",
      );
      return 2;
  }
}

try {
  process.exitCode = await main();
} catch (e) {
  console.error(e instanceof Error ? e.message : "content tool error");
  process.exitCode = 1;
}
