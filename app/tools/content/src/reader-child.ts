import { readerMain } from "./reader.ts";

// Child entry. argv: stagingDir inputPath outputPath. Environment arrives empty by design.
const [stagingDir, inputPath, outputPath] = process.argv.slice(2);
if (!stagingDir || !inputPath || !outputPath) {
  console.error("usage: reader-child <stagingDir> <input.json> <output.json>");
  process.exit(2);
}
try {
  const n = await readerMain(stagingDir, inputPath, outputPath, process.env);
  console.log(`read ${n} sources`);
} catch (e) {
  console.error(e instanceof Error ? e.message : "reader error");
  process.exit(1);
}
