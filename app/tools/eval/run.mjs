// Launcher for `npm run eval`. Registers the TypeScript resolve hook, then runs the CLI.
// Usage (from app/): npm run eval -- --chain fixture
import "./register.mjs";

const { main } = await import("./src/cli.ts");
process.exitCode = await main(process.argv.slice(2), process.env);
