# KaizenSprint MongoDB backup and restore

The backup command writes every non-system collection to a timestamped directory as MongoDB Extended JSON. Extended JSON preserves ObjectIds, dates, and other BSON values. Keep the backup directory on encrypted storage with access limited to the database administrators; snapshots contain credentials and employee data.

## Create and verify a backup

Set `MONGODB_URI` to the MongoDB Atlas connection string and optionally set `BACKUP_DIR` to a secure mounted location outside the application checkout. Then run:

```powershell
cd backend
npm run backup
npm run backup:verify
```

The verifier checks the newest timestamped snapshot. To verify a specific snapshot, set `BACKUP_PATH` to that directory before running `npm run backup:verify`.

## Restore a snapshot

Restore into a separate Atlas database first. Review the target database name and take a backup of the current target before proceeding. With MongoDB Database Tools installed and `MONGODB_URI` set to the intended restore target, run `mongoimport` once for each collection file in the chosen snapshot:

```powershell
mongoimport --uri "$env:MONGODB_URI" --collection tasks --file "<snapshot>\tasks.json" --jsonArray --mode upsert --upsertFields _id
```

Repeat with the actual collection name and file for each JSON file. Verify document counts and application behavior against the separate target before directing production traffic to it. Do not use `--drop` against a production database as part of routine restoration.

## Deployment configuration

Keep Atlas credentials, JWT secrets, Cloudinary credentials, mail credentials, `CORS_ORIGINS`, and `BACKUP_DIR` in the deployment platform's environment configuration. Do not commit `.env` files or backup snapshots. Add Render deploy hook URLs as GitHub Actions secrets named `RENDER_BACKEND_DEPLOY_HOOK` and `RENDER_FRONTEND_DEPLOY_HOOK`; the workflow calls configured hooks only after both build jobs pass on `main`.
