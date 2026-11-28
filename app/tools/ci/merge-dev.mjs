// Usage: npm run merge:dev <task-id>
// Merges task/<id> into dev. Any other target is refused (--into exists only so that the
// refusal is explicit and testable).
import { pathToFileURL } from "node:url";
import { mergeDev, Refusal } from "./merge-dev-lib.mjs";

/** @param {string[]} argv */
export async function main(argv) {
  const args = argv.slice();
  let target;
  const flag = args.findIndex((a) => a === "--into" || a === "--target");
  if (flag !== -1) {
    target = args[flag + 1];
    args.splice(flag, 2);
  }
  const id = args.find((a) => !a.startsWith("-"));
  if (!id) {
    console.error("usage: npm run merge:dev <task-id>");
    return 2;
  }
  try {
    await mergeDev({ id, target });
    return 0;
  } catch (error) {
    if (error instanceof Refusal) {
      console.error(`merge:dev refused: ${error.message}`);
      return 1;
    }
    console.error(
      `merge:dev error: ${error instanceof Error ? error.message : error}`,
    );
    return 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(await main(process.argv.slice(2)));
}
