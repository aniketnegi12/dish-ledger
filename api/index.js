import { createApp } from "../server/app.js";

// Built once per warm Vercel instance; the platform serves dist/ statically and
// rewrites every /api/* request here.
const app = createApp({ serveStatic: false });

export default function handler(req, res) {
  return app(req, res);
}
