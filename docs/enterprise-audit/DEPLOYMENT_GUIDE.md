# Deployment guide

The step-by-step guide for Render, MongoDB Atlas and email is [DEPLOYMENT.md](../../DEPLOYMENT.md). This page covers what to check around it. **Nothing has been deployed.**

## Before the first release

1. Push to a private GitHub repository and wait for both CI jobs to pass.
2. Deploy to a **staging** service with its own database and secrets.
3. On staging, register, invite someone, send a quotation, issue an invoice and run a payroll.
4. Make a backup, restore it into an empty database and open the app on it.
5. Set up an uptime check on `/api/health` and an alert on log lines with `"level":"error"`.
6. Repeat for production, turn on two-step verification for your own account, and require it in your organization.

## Every release

1. CI passes.
2. Make a backup.
3. Deploy. `npm run check` runs first, and the old version keeps running if it fails.
4. Check `/api/health` and sign in once.

**To go back:** use Rollback in Render. Data stays as it is. This audit's version only adds fields, so the previous version can still read the data. It would ignore two-step verification, though, so roll forward soon.

## Restore

```bash
npm run backup -w server -- --verify /safe/place/syncora.backup.gz
```

Then set `MONGODB_URI` to a **new, empty** database, run the restore, and point the app at it:

```bash
npm run restore -w server -- /safe/place/syncora.backup.gz
```

## Docker

There is no Dockerfile, because Render does not need one. The app has no local state and needs only Node 22 or newer and the settings in `server/.env.example`, so it can run in a container. That was not tested.

## Finding a problem

Each response has an `X-Request-Id`, and error messages for a 500 carry the same `requestId`. Search the logs for it.
