import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";

const outfile = path.join(os.tmpdir(), "pausekyc-run-eval.mjs");

await build({
  entryPoints: [path.resolve("scripts/run-eval.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
});

const result = spawnSync(process.execPath, [outfile, ...process.argv.slice(2)], {
  stdio: "inherit",
});

process.exit(result.status ?? 1);
