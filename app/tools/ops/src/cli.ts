import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finishTask } from "./finish.ts";
import { OpsError } from "./lib.ts";
import { writeMetrics } from "./metrics.ts";
import { pruneWorktrees, worktreeWarning } from "./prune.ts";
import { parseSmokeArgs, runSmoke } from "./smoke.ts";
import { startTask } from "./start.ts";

// app/tools/ops/src -> repository root
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

const [command, ...args] = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));

try {
  switch (command) {
    case "start":
      console.log(startTask(root, positional[0]));
      break;
    case "finish":
      console.log(finishTask(root, positional[0]));
      break;
    case "metrics":
      console.log(writeMetrics(root));
      break;
    case "prune":
      for (const line of pruneWorktrees(root, {
        dryRun: flags.has("--dry-run"),
        force: flags.has("--force"),
      }))
        console.log(line);
      break;
    case "smoke": {
      const smokeArgs = parseSmokeArgs(args);
      const result = await runSmoke({
        origin: smokeArgs.origin,
        mode: smokeArgs.mode,
        play: smokeArgs.play,
        // The cookie comes only from the environment, never from an argument.
        cookie:
          smokeArgs.mode === "private"
            ? process.env.HEBBEL_SMOKE_COOKIE
            : undefined,
      });
      for (const line of result.lines) console.log(line);
      console.log(`summary: ${result.passed} passed, ${result.failed} failed`);
      if (!result.ok) process.exitCode = 1;
      break;
    }
    case "worktrees-check": {
      const warning = worktreeWarning(root);
      if (warning) console.warn(warning);
      break;
    }
    default:
      throw new OpsError(
        "Usage: cli.ts start|finish <id> | metrics | prune [--dry-run] [--force] | worktrees-check | smoke --url <https-origin>",
      );
  }
} catch (error) {
  console.error(
    error instanceof OpsError ? `Refused: ${error.message}` : error,
  );
  process.exit(1);
}
