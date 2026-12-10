// Renders the Dish Ledger icon and splash SVGs into the Android res folders
// with headless Chrome. Run: node resources/render-android-icons.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const RES = "android/app/src/main/res";
const BROWN = "#6F4E37";
const LAVENDER = "#E6E0F0";

const work = mkdtempSync(join(tmpdir(), "dish-icons-"));

const BAR = 56;
const CHECK = "M404 520 L488 604 L636 428";

// Mark drawn on a 1024 box, used centred in different frames.
function mark(scale, cx, cy, color = LAVENDER) {
  return `<g transform="translate(${cx} ${cy}) scale(${scale}) translate(-512 -512)">
    <circle cx="512" cy="512" r="280" fill="none" stroke="${color}" stroke-width="${BAR}"/>
    <path d="${CHECK}" fill="none" stroke="${color}" stroke-width="68" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`;
}

function shot(name, width, height, body) {
  const html = `<!doctype html><html><head><style>
    html,body{margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden}
  </style></head><body>${body}</body></html>`;
  const file = join(work, `${name}.html`);
  writeFileSync(file, html);
  const out = join(work, `${name}.png`);
  execFileSync(CHROME, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--default-background-color=00000000",
    `--window-size=${width},${height}`,
    `--screenshot=${out}`,
    `file://${file}`,
  ], { stdio: "ignore" });
  return out;
}

const svg = (w, h, inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`;

const LAUNCHER = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
// Adaptive icon foreground: 108dp canvas, artwork inside the middle 66dp.
const FOREGROUND = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

const copy = (from, to) => {
  mkdirSync(to.split("/").slice(0, -1).join("/"), { recursive: true });
  execFileSync("cp", [from, to]);
};

for (const [dpi, size] of Object.entries(LAUNCHER)) {
  // Square icon with rounded corners, for launchers before Android 8.
  const square = shot(
    `launcher-${dpi}`,
    size,
    size,
    svg(
      size,
      size,
      `<rect width="${size}" height="${size}" rx="${(size * 0.22).toFixed(1)}" fill="${BROWN}"/>` +
        mark(size / 1024, size / 2, size / 2),
    ),
  );
  copy(square, `${RES}/mipmap-${dpi}/ic_launcher.png`);

  // Round icon.
  const round = shot(
    `round-${dpi}`,
    size,
    size,
    svg(
      size,
      size,
      `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="${BROWN}"/>` +
        mark((size * 0.78) / 1024, size / 2, size / 2),
    ),
  );
  copy(round, `${RES}/mipmap-${dpi}/ic_launcher_round.png`);

  // Adaptive foreground (transparent background, safe-zone artwork).
  const fgSize = FOREGROUND[dpi];
  const foreground = shot(
    `foreground-${dpi}`,
    fgSize,
    fgSize,
    svg(fgSize, fgSize, mark((fgSize * 0.88) / 1024, fgSize / 2, fgSize / 2)),
  );
  copy(foreground, `${RES}/mipmap-${dpi}/ic_launcher_foreground.png`);
}

const SPLASH = {
  "drawable": [480, 320],
  "drawable-port-mdpi": [320, 480],
  "drawable-port-hdpi": [480, 800],
  "drawable-port-xhdpi": [720, 1280],
  "drawable-port-xxhdpi": [960, 1600],
  "drawable-port-xxxhdpi": [1280, 1920],
  "drawable-land-mdpi": [480, 320],
  "drawable-land-hdpi": [800, 480],
  "drawable-land-xhdpi": [1280, 720],
  "drawable-land-xxhdpi": [1600, 960],
  "drawable-land-xxxhdpi": [1920, 1280],
};

for (const [dir, [w, h]] of Object.entries(SPLASH)) {
  const scale = (Math.min(w, h) * 0.55) / 1024;
  const splash = shot(
    `splash-${dir}`,
    w,
    h,
    svg(
      w,
      h,
      `<rect width="${w}" height="${h}" fill="${BROWN}"/>` + mark(scale, w / 2, h / 2),
    ),
  );
  copy(splash, `${RES}/${dir}/splash.png`);
}

rmSync(work, { recursive: true, force: true });
console.log("Android icons and splash screens rendered.");
