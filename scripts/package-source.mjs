// Zips the committed source for AMO's source code upload, next to the package in web-ext-artifacts/.
// Uses git archive, so only tracked files go in: no node_modules/, dist/ or local files.
// Usage: node scripts/package-source.mjs
import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";

const outdir = "web-ext-artifacts";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

// The archive is made from HEAD, so uncommitted changes would make it differ from the built package.
if (git("status", "--porcelain").trim()) {
  console.error("Working tree has uncommitted changes; commit or stash them so the source matches the build.");
  process.exit(1);
}

const { name, version } = JSON.parse(await readFile("package.json", "utf8"));
const file = `${outdir}/${name}-${version}-source.zip`;
await mkdir(outdir, { recursive: true });
git("archive", "--format=zip", `--prefix=${name}-${version}/`, "--output", file, "HEAD");
console.log(`Wrote ${file}`);
