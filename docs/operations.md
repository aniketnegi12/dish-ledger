# Running the ledger

Dish Ledger is one Node process serving the API and the built web app, backed by
one SQLite file. Everything below assumes that file lives on a mounted disk
(`DATA_DIR`), not on an ephemeral filesystem.

## Environment

| Variable | Purpose |
| --- | --- |
| `DATA_DIR` | Folder holding the ledger. Set this to the mounted disk, e.g. `/var/data`. |
| `DB_PATH` | Optional exact path to the SQLite file (overrides `DATA_DIR`). |
| `PORT` / `HOST` | Listen address. Production defaults to every interface on 3001. |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Only used when a database has no users yet. |
| `SEED_DEMO` | `true` adds six sample connections to an empty database; production defaults to off. |
| `BACKUP_DIR` | Where backup copies go. Defaults to `$DATA_DIR/backups`. |
| `BACKUP_KEEP` | How many copies to keep on disk (default 14). |
| `BACKUP_INTERVAL_HOURS` | Automatic backup cadence (default 24). |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PREFIX` | Optional S3-compatible bucket (works with Cloudflare R2 and friends). Without a bucket, backups stay on the disk only. |
| `ALERT_WEBHOOK_URL` | Optional Slack-compatible webhook pinged on 5xx errors and failed backups. |
| `TRUST_PROXY` | Set when the host terminates TLS in front of the app (production defaults to `1`). |

## Backups

A backup is a `VACUUM INTO` copy: consistent, safe to take while the shop is open.

- Automatic: the server writes one if the newest copy is older than
  `BACKUP_INTERVAL_HOURS`.
- Manual: **Settings → Back up now**, or `POST /api/backup/run` as an administrator.
- Files are named `dish-ledger-YYYY-MM-DD_HH-MM-SS.db` and pruned to `BACKUP_KEEP`.
- With `S3_BUCKET` set, each new copy is uploaded to `S3_PREFIX/dish-ledger-…db`
  as well.

### Restoring

1. `Settings → Export JSON` on the healthy instance (or keep the nightly files).
2. On the target instance, sign in as an administrator.
3. `Settings → Restore from JSON`, pick the file, confirm.
4. Check the dashboard totals, then the monthly ledger for the current month.

The JSON restore replaces packages, connections, receipts, package changes,
reminders and the audit trail. Users and sessions are left alone, so you stay
signed in. A backup can be restored into a different ledger; row IDs and
relationships are remapped so the other ledgers remain untouched.

For a raw file restore on the server: stop the process, copy the chosen
`dish-ledger-*.db` over `$DATA_DIR/dish-ledger.db`, delete the leftover
`-wal`/`-shm` files, and start again.

## Health and monitoring

`GET /api/health` needs no login and returns the schema version, database size,
free disk space and the newest backup. It answers `503` when the disk is below
`LOW_DISK_BYTES` (default 200 MB), which is also what the platform health check
reads.

Point an external uptime monitor at it, and set `ALERT_WEBHOOK_URL` so a 5xx or a
failed backup is reported instead of being discovered by a customer.
