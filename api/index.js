import { createApp } from "../server/app.js";

// One Express app per warm instance, created after the schema migration and
// seed finish. The database is Turso (see TURSO_DATABASE_URL), so every instance
// shares the same ledger.
let appPromise;

export default async function handler(req, res) {
  appPromise ||= createApp({ serveStatic: false });
  const app = await appPromise;
  return app(req, res);
}
