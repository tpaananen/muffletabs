// Rebuilds the screenshots in docs/screenshots/ from dist/, including the AMO listing images; see docs/screenshots/README.md.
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

/** The toolbar button's list of muted tabs, in each colour scheme; it follows the system's, like Firefox's popups. */
const POPUP_SHOTS = ["light", "dark"].map((theme) => ({ theme, file: `popup-${theme}.png` }));
/** The popup's width, 24rem in popup.css. */
const POPUP_WIDTH = 384;
const POPUP_WINDOW_HEIGHT = 600;
/** Empty pixels kept under the popup's last row. */
const POPUP_BOTTOM_MARGIN = 8;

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
const ADDON_ID = "muffle-tabs@tpaananen";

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

/**
 * The 1280×800 images for the addons.mozilla.org listing, in upload order. Each places cards of the options page
 * in columns, side by side; a card is named by a CSS selector.
 */
const LISTING_SHOTS = [
  {
    hash: "classic-access-light",
    file: "amo-1-overview-light.png",
    columns: [[".auto-mute-card", ".toolbar-card", 'section[aria-labelledby="shortcutsHeading"]'], [".exclusions-card"]],
  },
  { hash: "classic-access-light", file: "amo-2-exceptions-light.png", columns: [[".exclusions-card"]] },
  {
    hash: "classic-noaccess-light",
    file: "amo-3-no-tab-access-light.png",
    columns: [["#tabAccess", ".auto-mute-card"], [".exclusions-card"]],
  },
  {
    hash: "classic-access-dark",
    file: "amo-4-dark.png",
    columns: [[".auto-mute-card", 'section[aria-labelledby="lookHeading"]'], [".exclusions-card"]],
  },
];
const LISTING_SIZE = { width: 1280, height: 800 };
/** Space kept free around the cards in a listing image, and page background kept around each card. */
const LISTING_PADDING = 24;
const CARD_MARGIN = 12;
/** Cards are captured at this pixel density, so text stays sharp when they are scaled down to fit. */
const LISTING_DPR = 2;

/**
 * In the options page, once it has filled in its example data: each selector's box with CARD_MARGIN around it,
 * in page coordinates, or null before that.
 */
const cardBoxes = (selectors) => `(() => {
  if (!document.querySelector("#exclusions")?.children.length) return null;
  const m = ${CARD_MARGIN};
  return JSON.stringify(${JSON.stringify(selectors)}.map((selector) => {
    const element = document.querySelector(selector);
    if (!element || element.hidden) throw new Error("No visible " + selector);
    const r = element.getBoundingClientRect();
    return { x: r.left + scrollX - m, y: r.top + scrollY - m, width: r.width + 2 * m, height: r.height + 2 * m };
  }));
})()`;

/**
 * Places card images on a canvas of the given size, in the page's background colour: each column's cards stacked from
 * the top, columns side by side, the whole centred, and scaled down only as far as needed to fit within the padding.
 */
const COMPOSE = `
import json, sys
from PIL import Image

spec = json.loads(sys.argv[1])
columns = [[Image.open(path).convert("RGB") for path in column] for column in spec["columns"]]
widths = [max(image.width for image in column) for column in columns]
heights = [sum(image.height for image in column) for column in columns]
dpr, pad = spec["dpr"], spec["padding"]
scale = min(1 / dpr, (spec["width"] - 2 * pad) / sum(widths), (spec["height"] - 2 * pad) / max(heights))
group = Image.new("RGB", (sum(widths), max(heights)), columns[0][0].getpixel((2, 2)))
x = 0
for column, width, height in zip(columns, widths, heights):
    y = 0
    for image in column:
        group.paste(image, (x + (width - image.width) // 2, y))
        y += image.height
    x += width
group = group.resize((round(group.width * scale), round(group.height * scale)), Image.LANCZOS)
canvas = Image.new("RGB", (spec["width"], spec["height"]), group.getpixel((2, 2)))
canvas.paste(group, ((canvas.width - group.width) // 2, (canvas.height - group.height) // 2))
canvas.save(spec["out"], optimize=True)
print(spec["out"].rsplit("/", 1)[1], canvas.width, "x", canvas.height, "scale", round(scale * dpr, 2))
`;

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

/** Captures the cards of each LISTING_SHOTS entry from the options page at pageUrl and composes its image in out. */
const shootListing = async (profile, pageUrl, out) => {
  await mkdir(profile);
  const { send, stop } = await startFirefox(profile);
  try {
    await send("session.new", { capabilities: {} });
    const { contexts } = await send("browsingContext.getTree");
    const context = contexts[0].context;
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send("script.evaluate", { target: { context }, expression, awaitPromise: true });
      if (exceptionDetails) throw new Error(`options page: ${exceptionDetails.text}`);
      return result.value;
    };
    for (const { hash, file, columns } of LISTING_SHOTS) {
      // The stub reads the hash only when the page loads, so leave the page before loading it with another hash.
      await send("browsingContext.navigate", { context, url: "about:blank", wait: "complete" });
      await send("browsingContext.navigate", { context, url: `${pageUrl}#${hash}`, wait: "complete" });
      // Only a web page takes a viewport, not the privileged blank page the session starts on.
      await send("browsingContext.setViewport", {
        context,
        viewport: { width: WIDTH, height: WINDOW_HEIGHT },
        devicePixelRatio: LISTING_DPR,
      });
      const selectors = columns.flat();
      let boxes = null;
      for (let tries = 0; !boxes; tries++) {
        if (tries === 100) throw new Error(`The options page (#${hash}) did not finish loading`);
        await new Promise((wait) => setTimeout(wait, 100));
        boxes = await evaluate(cardBoxes(selectors));
      }
      await evaluate("document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))");
      const cards = [];
      for (const [index, box] of JSON.parse(boxes).entries()) {
        const { data } = await send("browsingContext.captureScreenshot", { context, origin: "document", clip: { type: "box", ...box } });
        const card = join(out, `card-${index}-${file}`);
        await writeFile(card, Buffer.from(data, "base64"));
        cards.push(card);
      }
      let next = 0;
      const spec = {
        out: join(out, file),
        columns: columns.map((column) => column.map(() => cards[next++])),
        ...LISTING_SIZE,
        padding: LISTING_PADDING,
        dpr: LISTING_DPR,
      };
      execFileSync("python3", ["-c", COMPOSE, JSON.stringify(spec)], { stdio: "inherit" });
    }
  } finally {
    await stop();
  }
};

/**
 * Copies the built page dist/<name>/<name>.html into work, with the browser API stand-in loaded before its script,
 * and returns the copy's file URL. The icons go along, since pages show them from ../icons.
 */
const preparePage = async (work, name, data) => {
  const page = join(work, name);
  await cp(join("dist", name), page, { recursive: true });
  await cp("dist/icons", join(work, "icons"), { recursive: true });
  await cp("scripts/screenshot-stub.js", join(page, "stub.js"));
  await writeFile(join(page, "data.js"), `globalThis.SCREENSHOT_DATA = ${JSON.stringify(data)};\n`);
  const htmlFile = join(page, `${name}.html`);
  const html = await readFile(htmlFile, "utf8");
  const scripts = `<script src="${name}.js"></script>`;
  if (!html.includes(scripts)) throw new Error(`dist/${name}/${name}.html has no ${scripts}`);
  await writeFile(htmlFile, html.replace(scripts, `<script src="data.js"></script><script src="stub.js"></script>${scripts}`));
  return pathToFileURL(htmlFile).href;
};

/** Shoots the popup page at popupUrl in each colour scheme, each with its own profile, and trims them. */
const shootPopup = async (work, popupUrl, out) => {
  for (const { theme, file } of POPUP_SHOTS) {
    const profile = join(work, `profile-popup-${theme}`);
    await mkdir(profile);
    await writeFile(join(profile, "user.js"), `user_pref("ui.systemUsesDarkTheme", ${theme === "dark" ? 1 : 0});\n`);
    execFileSync(
      "firefox",
      [
        "--headless",
        "--no-remote",
        "--profile",
        profile,
        `--window-size=${POPUP_WIDTH},${POPUP_WINDOW_HEIGHT}`,
        "--screenshot",
        join(out, file),
        popupUrl,
      ],
      { stdio: "ignore" },
    );
  }
  const shots = POPUP_SHOTS.map(({ file }) => join(out, file));
  execFileSync("python3", ["-c", TRIM, String(POPUP_BOTTOM_MARGIN), ...shots], { stdio: "inherit" });
};

const work = await mkdtemp(join(tmpdir(), "muffletabs-screenshots-"));
try {
  const data = { messages: await readJson("static/_locales/en/messages.json"), manifest: await readJson("static/manifest.json") };
  const pageUrl = await preparePage(work, "options", data);
  const popupUrl = await preparePage(work, "popup", data);

  const profile = join(work, "profile");
  const out = join(work, "out");
  await mkdir(profile);
  await mkdir(out);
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

  await shootListing(join(work, "profile-listing"), pageUrl, out);
  await shootPopup(work, popupUrl, out);

  const files = [...SHOTS, ...HEADER_SHOTS, ...LISTING_SHOTS, ...POPUP_SHOTS].map(({ file }) => file);
  for (const file of [...files, ANIMATION]) await cp(join(out, file), join(OUT_DIR, file));
  console.log(`Wrote ${files.length} screenshots and ${ANIMATION} to ${OUT_DIR}/`);
} finally {
  await rm(work, { recursive: true, force: true });
}
