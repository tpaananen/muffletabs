// Rebuilds the options page screenshots in docs/screenshots/ from dist/, see docs/screenshots/README.md.
// Needs Firefox, and Python 3 with Pillow to trim the images.
// Usage: npm run screenshots (builds first), or node scripts/update-screenshots.mjs after a build.
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const OUT_DIR = "docs/screenshots";
const WIDTH = 760;
/** Taller than the page, so it fits in one shot without a scrollbar; --screenshot captures only the window. */
const WINDOW_HEIGHT = 2600;
/** Empty pixels kept under the last card when the rest is trimmed. */
const BOTTOM_MARGIN = 23;

const SHOTS = ["classic", "nova"].flatMap((look) =>
  ["access", "noaccess"].flatMap((access) =>
    ["light", "dark"].map((theme) => ({
      hash: `${look}-${access}-${theme}`,
      file: `options${look === "nova" ? "-nova" : ""}${access === "noaccess" ? "-no-tab-access" : ""}-${theme}.png`,
    })),
  ),
);

/** Crops each image to its content, keeping BOTTOM_MARGIN rows of the background colour below it. */
const TRIM = `
import sys
from PIL import Image, ImageChops

margin = int(sys.argv[1])
for path in sys.argv[2:]:
    image = Image.open(path).convert("RGB")
    background = Image.new("RGB", image.size, image.getpixel((2, image.height - 2)))
    height = min(image.height, ImageChops.difference(image, background).getbbox()[3] + margin)
    image.crop((0, 0, image.width, height)).save(path, optimize=True)
    print(path.rsplit("/", 1)[1], image.width, "x", height)
`;

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

const work = await mkdtemp(join(tmpdir(), "mutetabs-screenshots-"));
try {
  // The built page, with the browser API stand-in loaded before options.js.
  const page = join(work, "options");
  await cp("dist/options", page, { recursive: true });
  await cp("scripts/screenshot-stub.js", join(page, "stub.js"));
  const data = { messages: await readJson("static/_locales/en/messages.json"), manifest: await readJson("static/manifest.json") };
  await writeFile(join(page, "data.js"), `globalThis.SCREENSHOT_DATA = ${JSON.stringify(data)};\n`);
  const html = await readFile(join(page, "options.html"), "utf8");
  const scripts = '<script src="options.js"></script>';
  if (!html.includes(scripts)) throw new Error(`dist/options/options.html has no ${scripts}`);
  await writeFile(
    join(page, "options.html"),
    html.replace(scripts, `<script src="data.js"></script><script src="stub.js"></script>${scripts}`),
  );

  const profile = join(work, "profile");
  const out = join(work, "out");
  await mkdir(profile);
  await mkdir(out);
  const pageUrl = pathToFileURL(join(page, "options.html")).href;
  for (const { hash, file } of SHOTS) {
    execFileSync(
      "firefox",
      [
        "--headless",
        "--no-remote",
        "--profile",
        profile,
        `--window-size=${WIDTH},${WINDOW_HEIGHT}`,
        "--screenshot",
        join(out, file),
        `${pageUrl}#${hash}`,
      ],
      { stdio: "ignore" },
    );
  }

  const shots = SHOTS.map(({ file }) => join(out, file));
  execFileSync("python3", ["-c", TRIM, String(BOTTOM_MARGIN), ...shots], { stdio: "inherit" });
  for (const { file } of SHOTS) await cp(join(out, file), join(OUT_DIR, file));
  console.log(`Wrote ${SHOTS.length} screenshots to ${OUT_DIR}/`);
} finally {
  await rm(work, { recursive: true, force: true });
}
