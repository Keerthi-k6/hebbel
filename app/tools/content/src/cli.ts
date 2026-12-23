import { existsSync, readdirSync } from "node:fs";
import { type Day, DaySchema } from "@hebbel/contracts";
import { bankPublished } from "./bank.ts";
import { writeBankSql } from "./bank-sql.ts";
import {
  recheckChainToPreflight,
  recheckProviderFromEnv,
  trackedRecheck,
} from "./claude-recheck.ts";
import { fill } from "./fill.ts";
import { generate, rangeFor, redraftPrompt, topUp } from "./generate.ts";
import {
  ContentError,
  defaultRoot,
  dirs,
  readJson,
  writeJsonInside,
} from "./paths.ts";
import {
  fixtureProvider,
  GENERATE_MODEL,
  type ModelProvider,
  preflightModels,
  providerFromEnv,
} from "./provider.ts";
import { publishDay } from "./publish.ts";
import { rederiveStagedTiers } from "./rarity.ts";
import { type Extract, runReader } from "./reader.ts";
import { parseReport } from "./report.ts";
import { run } from "./run.ts";
import { trackingProvider } from "./usage.ts";
import {
  DUPLICATE_WINDOW_DAYS,
  onlyDay,
  pendingDays,
  RecheckUnavailableError,
  rarityIssues,
  type VerifyReport,
  verifyBatch,
  verifyDay,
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

/**
 * Verifies one staged day now (D-111): the reader fetches the day's sources,
 * the second model checks the answers, and the report is written over the old
 * one. The top-up loop calls this between rounds so each round works from
 * real counts. Incremental since D-116: the previous sealed report's verdict
 * cache is passed in, so only answers that were never judged (or whose
 * excerpt changed) are re-sent to the second model. The previous report's
 * content hash may differ from the staged day (a top-up or redraft changed
 * it); the cache is keyed by content, so only unchanged answers are reused.
 */
async function verifyOneDay(
  root: string,
  day: Day,
  recheck: ModelProvider,
): Promise<VerifyReport> {
  const d = dirs(root);
  const urls = day.prompts.flatMap((p) =>
    p.answers.flatMap((a) => a.sources.map((s) => s.url)),
  );
  const extracts = await runReader(root, urls, `verify-${Date.now()}`);
  const history = [...loadDays(d.days), day];
  const reportPath = `${d.stagingReports}/${day.dayId}.json`;
  let previous: VerifyReport | null = null;
  try {
    previous = parseReport(readJson(reportPath));
  } catch {
    previous = null;
  }
  const report = await verifyDay(day, { extracts, recheck, history, previous });
  writeJsonInside(d.staging, reportPath, report);
  return report;
}

async function main(): Promise<number> {
  const root = defaultRoot;
  const d = dirs(root);
  switch (command) {
    case "generate": {
      // --top-up <dayId> and --redraft-prompt <dayId> <n> (D-111): repair
      // commands for a staged day that verify found under the 12 minimum.
      // Both need the generate model and, for the between-round verify, the
      // second model, so both keys are checked before any work.
      const topUpDay = flag("top-up");
      const rpIndex = args.indexOf("--redraft-prompt");
      if (topUpDay !== undefined || rpIndex >= 0) {
        const provider = providerFromEnv(process.env);
        if (!provider) {
          console.error(
            "No model key (GROQ_API_KEY) in the environment. Stopping before generating; nothing written. (Q4 is open.)",
          );
          return 1;
        }
        const recheck = recheckProviderFromEnv(process.env);
        if (!recheck) {
          console.error(
            "No model key for the second-model check. Failing closed.",
          );
          return 1;
        }
        // The whole recheck chain is preflighted (D-116), so a retired
        // fallback id also stops in one second.
        await preflightModels(process.env, [
          GENERATE_MODEL,
          ...recheckChainToPreflight(process.env),
        ]);
        if (topUpDay !== undefined) {
          const result = await topUp(root, {
            provider: trackingProvider(provider, root),
            dayId: topUpDay,
            verify: (day) =>
              verifyOneDay(
                root,
                day,
                trackedRecheck(recheck, root, process.env),
              ),
          });
          return result.report.passed ? 0 : 1;
        }
        const dayId = args[rpIndex + 1];
        const position = Number(args[rpIndex + 2]);
        if (dayId === undefined || !Number.isInteger(position)) {
          throw new ContentError(
            "usage: content:generate --redraft-prompt <dayId> <1..7>",
          );
        }
        await redraftPrompt(root, {
          provider: trackingProvider(provider, root),
          dayId,
          position,
        });
        return 0;
      }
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
        provider: trackingProvider(provider, root),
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
      // --rederive-tiers (P2-40): the mechanical tier re-derive for the staged
      // days. No model, no key: each day's shares are normalised and its tiers
      // re-derived through the P2-38 rule, so a day drafted before the gate
      // passes the D-121 gate without a keyed run.
      if (args.includes("--rederive-tiers")) {
        const report = rederiveStagedTiers(root, {
          only: flag("only"),
          gate: rarityIssues,
        });
        for (const r of report.days) {
          if (r.error !== undefined) {
            console.log(`rederive ${r.dayId}: failed (${r.error})`);
            continue;
          }
          if (!r.written) {
            console.log(
              `rederive ${r.dayId}: already consistent, nothing written`,
            );
          }
          for (const m of r.moves) {
            console.log(
              `  ${r.dayId} prompt ${m.position} "${m.display}": ${m.fromTier} ${m.fromShare.toFixed(4)} -> ${m.toTier} ${m.toShare.toFixed(4)}`,
            );
          }
          for (const line of r.remaining)
            console.log(`  ${r.dayId} still fails the gate: ${line}`);
        }
        console.log(
          `rederive: ${report.written} day(s) written, ${report.consistent} already consistent, ${report.failed} failed`,
        );
        return report.failed === 0 ? 0 : 1;
      }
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
        : recheckProviderFromEnv(process.env);
      if (!recheck) {
        console.error(
          "No model key for the second-model check. Failing closed; use --fixture for a dry run.",
        );
        return 1;
      }
      // The whole recheck chain is preflighted (D-116), fallbacks included.
      if (!useFixture)
        await preflightModels(process.env, [
          ...recheckChainToPreflight(process.env),
        ]);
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
          {
            extracts,
            recheck: useFixture
              ? recheck
              : trackedRecheck(recheck, root, process.env),
            history,
          },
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
    case "fill": {
      // The whole per-day chain for a range of days (D-112): generate if not
      // staged, verify, top-up, redraft, re-verifying after each changing
      // step, continuing past failed days. Both keys are checked before any
      // work, like the repair commands.
      const provider = providerFromEnv(process.env);
      if (!provider) {
        console.error(
          "No model key (GROQ_API_KEY) in the environment. Stopping before generating; nothing written. (Q4 is open.)",
        );
        return 1;
      }
      const recheck = recheckProviderFromEnv(process.env);
      if (!recheck) {
        console.error(
          "No model key for the second-model check. Failing closed.",
        );
        return 1;
      }
      // The whole recheck chain is preflighted (D-116), fallbacks included.
      await preflightModels(process.env, [
        GENERATE_MODEL,
        ...recheckChainToPreflight(process.env),
      ]);
      const numberFlag = flag("number");
      const result = await fill(root, {
        provider: trackingProvider(provider, root),
        from: flag("from") ?? new Date().toISOString().slice(0, 10),
        days: Number(flag("days") ?? "14"),
        number: numberFlag === undefined ? undefined : Number(numberFlag),
        verify: (day) =>
          verifyOneDay(root, day, trackedRecheck(recheck, root, process.env)),
      });
      return result.stopped === null &&
        result.results.every((r) => r.status !== "failed")
        ? 0
        : 1;
    }
    case "run": {
      // The unattended fill loop (P2-43): one command over a range of days
      // that waits out the provider limits itself and stops with one clear
      // next step when a day needs a person. Both keys are checked before any
      // work, like fill. Never publishes.
      const provider = providerFromEnv(process.env);
      if (!provider) {
        console.error(
          "No model key (GROQ_API_KEY) in the environment. Stopping before generating; nothing written. (Q4 is open.)",
        );
        return 1;
      }
      const recheck = recheckProviderFromEnv(process.env);
      if (!recheck) {
        console.error(
          "No model key for the second-model check. Failing closed.",
        );
        return 1;
      }
      // The whole recheck chain is preflighted (D-116), fallbacks included.
      await preflightModels(process.env, [
        GENERATE_MODEL,
        ...recheckChainToPreflight(process.env),
      ]);
      const result = await run(root, {
        provider: trackingProvider(provider, root),
        from: flag("from") ?? new Date().toISOString().slice(0, 10),
        days: Number(flag("days") ?? "14"),
        verify: (day) =>
          verifyOneDay(root, day, trackedRecheck(recheck, root, process.env)),
      });
      return result.stopped === null ? 0 : 1;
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
        "usage: cli.ts generate|verify|fill|run|bank|bank-sql|publish (--only <dayId> restricts generate or verify to one day; --top-up <dayId> and --redraft-prompt <dayId> <n> repair a staged day; verify --rederive-tiers [--only <dayId>] re-derives the staged tiers without a model; fill --from <day> --days <n> [--number <k>] runs the whole chain for a range of days; run --from <day> --days <n> is the unattended fill loop that waits out the provider limits itself)",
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
