// Bundles the TypeScript entry points into dist/ and copies static/ beside them.
// Usage: node scripts/build.mjs [--watch]
import { spawn } from "node:child_process";
import { cp, watch as fsWatch, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as esbuild from "esbuild";

const watchMode = process.argv.includes("--watch");
const staticDir = "static";
const outdir = "dist";

/** @type {import("esbuild").BuildOptions} */
const options = {
  entryPoints: {
    background: "src/background/background.ts",
    "options/options": "src/options/options.ts",
    "popup/popup": "src/popup/popup.ts",
  },
  outdir,
  bundle: true,
  format: "iife",
  target: "firefox153",
  minify: false,
  sourcemap: watchMode ? "inline" : false,
  logLevel: "info",
};

/** package.json holds the only copy of the version; the manifest gets it here. */
async function writeManifest() {
  const { version } = JSON.parse(await readFile("package.json", "utf8"));
  const manifest = JSON.parse(await readFile(join(staticDir, "manifest.json"), "utf8"));
  await writeFile(join(outdir, "manifest.json"), `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
}

async function copyStatic() {
  await cp(staticDir, outdir, { recursive: true });
  await writeManifest();
}

/** Copies one changed path, or removes it from dist/ when it was deleted from static/. */
async function syncStatic(relativePath) {
  const source = join(staticDir, relativePath);
  const target = join(outdir, relativePath);
  try {
    await cp(source, target, { recursive: true });
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    await rm(target, { recursive: true, force: true });
  }
  if (relativePath === "manifest.json") await writeManifest();
}

await rm(outdir, { recursive: true, force: true });
await copyStatic();

if (watchMode) {
  // esbuild does not type-check, so run tsc beside it and let it report errors.
  const checkers = ["tsconfig.json", "test/tsconfig.json"].map((project) =>
    spawn(process.execPath, [join("node_modules", "typescript", "bin", "tsc"), "-p", project, "--watch", "--preserveWatchOutput"], {
      stdio: "inherit",
    }),
  );
  // Stop the type-checkers with us, also when we are killed rather than interrupted.
  const stop = () => {
    for (const checker of checkers) checker.kill();
    process.exit();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log("Watching src/ and static/ for changes...");
  for await (const event of fsWatch(staticDir, { recursive: true })) {
    if (event.filename) {
      await syncStatic(event.filename);
    } else {
      await copyStatic();
    }
    console.log(`Updated ${event.filename ?? "static/"} in dist/`);
  }
} else {
  await esbuild.build(options);
}
