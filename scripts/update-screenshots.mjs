// Rebuilds the screenshots in docs/screenshots/ from dist/, see docs/screenshots/README.md.
// Needs Firefox, and Python 3 with Pillow to trim the images and make the animated one.
// Usage: npm run screenshots (builds first), or node scripts/update-screenshots.mjs after a build.
import { execFileSync, spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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

/** The animated image in the README: every options page shot in turn, those with tab access first. */
const ANIMATION = "options.webp";
const ANIMATION_FRAMES = [...SHOTS].sort((a, b) => Number(a.file.includes("no-tab-access")) - Number(b.file.includes("no-tab-access")));
/** How long each frame shows, in milliseconds. */
const FRAME_DURATION = 4000;

/**
 * Joins the images into a looping, lossless animated WebP. Frames must be the same size, so shorter images are
 * extended at the bottom with their own background colour.
 */
const ANIMATE = `
import sys
from PIL import Image

duration, out = int(sys.argv[1]), sys.argv[2]
images = [Image.open(path).convert("RGB") for path in sys.argv[3:]]
height = max(image.height for image in images)
frames = []
for image in images:
    frame = Image.new("RGB", (image.width, height), image.getpixel((2, image.height - 2)))
    frame.paste(image)
    frames.append(frame)
frames[0].save(out, save_all=True, append_images=frames[1:], duration=duration, loop=0, lossless=True, method=6)
print(out.rsplit("/", 1)[1], frames[0].width, "x", height, len(frames), "frames")
`;

/** The extension's header in Firefox's own add-ons manager, in each theme. */
const HEADER_SHOTS = ["light", "dark"].map((theme) => ({ theme, file: `addon-header-${theme}.png` }));
/** Page background kept around the add-on card in the header screenshots. */
const HEADER_MARGIN = 16;
const ADDON_ID = "muffletabs@tpaananen";

/**
 * In about:addons, with the add-on's Preferences tab open: the box from just above the add-on card down to the
 * bottom of its tab row, once the card, the tab row and the icon are ready, or null before that.
 */
const HEADER_BOX = `(() => {
  const card = document.querySelector("addon-card moz-card");
  const tabs = card?.querySelector(".tab-group");
  const icon = card?.querySelector("img.addon-icon");
  if (!tabs || !icon?.complete || !tabs.querySelector('[name="preferences"][aria-selected="true"]')) return null;
  document.activeElement?.blur();
  const c = card.getBoundingClientRect();
  const t = tabs.getBoundingClientRect();
  const m = ${HEADER_MARGIN};
  return JSON.stringify({ x: c.left - m, y: c.top - m, width: c.width + 2 * m, height: t.bottom - c.top + m });
})()`;

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

/**
 * Starts headless Firefox with WebDriver BiDi on the given profile and returns a command sender and a stop function.
 * System access lets the session open about:addons and run script in it.
 */
const startFirefox = async (profile) => {
  const firefox = spawn(
    "firefox",
    ["--headless", "--no-remote", "--profile", profile, "--window-size=1200,800", "--remote-debugging-port=0"],
    { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" } },
  );
  const exited = new Promise((done) => firefox.once("exit", done));
  const address = await new Promise((found, fail) => {
    let output = "";
    firefox.stderr.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/WebDriver BiDi listening on (ws:\/\/\S+)/);
      if (match) found(match[1]);
    });
    exited.then(() => fail(new Error(`Firefox exited before WebDriver BiDi started:\n${output}`)));
  });
  const socket = new WebSocket(`${address}/session`);
  await new Promise((open, fail) => {
    socket.addEventListener("open", open, { once: true });
    socket.addEventListener("error", () => fail(new Error(`Could not connect to ${address}`)), { once: true });
  });
  const pending = new Map();
  let lastId = 0;
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const reply = pending.get(message.id);
    if (!reply) return;
    pending.delete(message.id);
    if (message.type === "error") reply.fail(new Error(`${message.error}: ${message.message}`));
    else reply.done(message.result);
  });
  const send = (method, params = {}) =>
    new Promise((done, fail) => {
      const id = ++lastId;
      pending.set(id, { done, fail });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const stop = async () => {
    socket.close();
    firefox.kill();
    await exited;
  };
  return { send, stop };
};

/** Installs dist/ as a temporary add-on and screenshots its header in about:addons, in the given theme. */
const shootAddonHeader = async (profile, theme, file) => {
  await mkdir(profile);
  await writeFile(join(profile, "user.js"), `user_pref("ui.systemUsesDarkTheme", ${theme === "dark" ? 1 : 0});\n`);
  const { send, stop } = await startFirefox(profile);
  try {
    await send("session.new", { capabilities: {} });
    await send("webExtension.install", { extensionData: { type: "path", path: resolve("dist") } });
    const { contexts } = await send("browsingContext.getTree");
    const context = contexts[0].context;
    await send("browsingContext.navigate", { context, url: "about:addons", wait: "complete" });
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send("script.evaluate", {
        target: { context },
        expression,
        awaitPromise: true,
      });
      if (exceptionDetails) throw new Error(`about:addons: ${exceptionDetails.text}`);
      return result.value;
    };
    await evaluate(`gViewController.loadView("addons://detail/${encodeURIComponent(ADDON_ID)}/preferences")`);
    let box = null;
    for (let tries = 0; !box; tries++) {
      if (tries === 100) throw new Error("The add-on card in about:addons did not finish loading");
      await new Promise((wait) => setTimeout(wait, 100));
      box = await evaluate(HEADER_BOX);
    }
    // Let the page repaint without the focus ring that HEADER_BOX removed.
    await evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
    const { data } = await send("browsingContext.captureScreenshot", {
      context,
      clip: { type: "box", ...JSON.parse(box) },
    });
    await writeFile(file, Buffer.from(data, "base64"));
  } finally {
    await stop();
  }
};

const work = await mkdtemp(join(tmpdir(), "muffletabs-screenshots-"));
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
  execFileSync(
    "python3",
    ["-c", ANIMATE, String(FRAME_DURATION), join(out, ANIMATION), ...ANIMATION_FRAMES.map(({ file }) => join(out, file))],
    { stdio: "inherit" },
  );

  for (const { theme, file } of HEADER_SHOTS) {
    await shootAddonHeader(join(work, `profile-${theme}`), theme, join(out, file));
    console.log(file);
  }

  const files = [...SHOTS, ...HEADER_SHOTS].map(({ file }) => file);
  for (const file of [...files, ANIMATION]) await cp(join(out, file), join(OUT_DIR, file));
  console.log(`Wrote ${files.length} screenshots and ${ANIMATION} to ${OUT_DIR}/`);
} finally {
  await rm(work, { recursive: true, force: true });
}
