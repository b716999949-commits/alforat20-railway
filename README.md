# الفرات موبايل — V7

The deployed application source is **runtime/**. Docker now copies this directory directly; the old root files and `alfurat-site.tar.gz` are retained only as historical sources and a migration-test fixture.

Run with Node.js 22.23.5 or newer:

```sh
cd runtime
# Set ADMIN_PASSWORD securely to at least 20 characters.
node server.mjs
```

Railway keeps the existing service, domain and `/data` volume. The database remains `/data/alfurat-v3.sqlite3`; do not replace it with the older Python STORE_DB_PATH database. No production customer data or secrets are in this change.

Before the first V7 start on an existing database, the application requires a consistent, integrity-checked `v7-backups/before-v7.sqlite3`. It fails safely if the backup cannot be created. Daily verified copies retain the last three days **on the same volume**; they are not offsite disaster recovery. `/api/admin/backup` remains available to the owner for separate safekeeping. `/api/admin/security` reports authenticated health and backup state.

```sh
node --test runtime/tests/*.test.mjs
python3 runtime/tests/assets.py
```

Rate limits and concurrency caps are sized for the current single SQLite instance. Do not add replicas sharing independent databases. Reassess real traffic and move to a shared database/edge protection before scaling beyond this design.
