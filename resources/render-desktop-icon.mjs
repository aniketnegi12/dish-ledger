// Renders the desktop app icon from the same mark as the phone apps.
// Run: node resources/render-desktop-icon.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BROWN = "#6F4E37";
const LAVENDER = "#E6E0F0";
const SIZE = 1024;

const work = mkdtempSync(join(tmpdir(), "dish-desktop-icon-"));

const mark = `<g>
  <circle cx="512" cy="512" r="280" fill="none" stroke="${LAVENDER}" stroke-width="56"/>
  <path d="M404 520 L488 604 L636 428" fill="none" stroke="${LAVENDER}" stroke-width="68"
        stroke-linecap="round" stroke-linejoin="round"/>
</g>`;

const html = `<!doctype html><html><head><style>
  html,body{margin:0;padding:0;width:${SIZE}px;height:${SIZE}px;overflow:hidden}
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 1024 1024">
  <rect width="1024" height="1024" rx="225" fill="${BROWN}"/>
  ${mark}
</svg>
</body></html>`;

const file = join(work, "icon.html");
writeFileSync(file, html);

mkdirSync("desktop/build", { recursive: true });

execFileSync(CHROME, [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--force-device-scale-factor=1",
  "--default-background-color=00000000",
  `--window-size=${SIZE},${SIZE}`,
  "--screenshot=desktop/build/icon.png",
  `file://${file}`,
], { stdio: "ignore" });

rmSync(work, { recursive: true, force: true });
console.log("Desktop icon rendered to desktop/build/icon.png");
