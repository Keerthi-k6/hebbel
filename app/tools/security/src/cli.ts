import { fileURLToPath } from "node:url";
import { runHeaders } from "./headers.ts";
import { runLicences } from "./licences.ts";
import {
  blockingFindings,
  type Report,
  ToolError,
  utcDate,
  writeReport,
} from "./report.ts";
import { runStatic } from "./semgrep.ts";
import { runDast } from "./zap.ts";

const APP_DIR = fileURLToPath(new URL("../../../", import.meta.url));
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

const USAGE = `Usage: node tools/security/src/cli.ts <static|dast|headers|licences> [url]
Normally run through: npm run audit:static | audit:dast -- <url> | audit:headers -- <url> | audit:licences
Exit codes: 0 no open high findings, 2 open high or critical findings, 1 the tool failed (nothing written).`;

async function run(
  command: string | undefined,
  args: string[],
): Promise<Report> {
  const date = utcDate();
  switch (command) {
    case "static":
      return runStatic({ appDir: APP_DIR, date });
    case "dast":
      return runDast({ appDir: APP_DIR, date }, args);
    case "headers":
      return runHeaders({ date }, args);
    case "licences":
      return runLicences({ appDir: APP_DIR, date });
    default:
      throw new ToolError(USAGE);
  }
}

try {
  const [command, ...args] = process.argv.slice(2);
  const report = await run(command, args);
  const path = writeReport(ROOT, report);
  const blocking = blockingFindings(report.findings).length;
  console.log(
    `${report.tool}: ${report.findings.length} finding(s), ${blocking} open high or critical. Written to ${path.slice(ROOT.length)}`,
  );
  process.exitCode = blocking > 0 ? 2 : 0;
} catch (error) {
  console.error(error instanceof ToolError ? error.message : error);
  process.exitCode = 1;
}
