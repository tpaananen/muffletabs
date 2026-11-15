// Bundles the TypeScript entry points into dist/ and copies static/ beside them.
// Usage: node scripts/build.mjs [--watch]
import { cp, rm, watch as fsWatch } from "node:fs/promises";
import * as esbuild from "esbuild";

const watchMode = process.argv.includes("--watch");
const outdir = "dist";

/** @type {import("esbuild").BuildOptions} */
const options = {
  entryPoints: {
    background: "src/background.ts",
    "options/options": "src/options/options.ts",
  },
  outdir,
  bundle: true,
  format: "iife",
  target: "firefox153",
  minify: false,
  sourcemap: watchMode ? "inline" : false,
  logLevel: "info",
};

async function copyStatic() {
  await cp("static", outdir, { recursive: true });
}

await rm(outdir, { recursive: true, force: true });
await copyStatic();

if (watchMode) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log("Watching src/ and static/ for changes...");
  for await (const _event of fsWatch("static", { recursive: true })) {
    await copyStatic();
    console.log("Copied static/ to dist/");
  }
} else {
  await esbuild.build(options);
}
