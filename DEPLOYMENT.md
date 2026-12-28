# Deploying Syncora

The setup is one [Render](https://render.com) web service that runs the API and serves the web app, a [MongoDB Atlas](https://www.mongodb.com/atlas) database, and any email provider that offers SMTP. Web and API share one address, so sign-in cookies work without extra settings.

`render.yaml` describes the service. It uses Render's smallest paid plan: the free plan blocks the usual email ports (25, 465 and 587) and sleeps after 15 idle minutes, which also stops activity reminders.

Keep passwords and connection strings in Render's settings only. Never put them in the code, in Git or in a chat.

## 1. Put the code on GitHub

Create an empty **private** repository on GitHub, then run these in the project folder, with your repository's address in the third one:

```bash
git init -b main && git add . && git commit -m "Syncora"
```

```bash
git status --ignored --short
```

```bash
git remote add origin https://github.com/YOU/syncora.git && git push -u origin main
```

The second command should list `server/.env` with `!!`, which means it stays out of Git.

## 2. Create the database

1. In Atlas, create a cluster in or near Singapore, the region in `render.yaml`. To use another region, change both now: Render cannot move a service later.
2. Under **Database Access**, add a user with a generated password and only the `readWrite` role on the `syncora` database.
3. Copy the Node.js connection string. Fill in the user and password, and add the database name before the `?`:
   `mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/syncora?retryWrites=true&w=majority`
4. Network access is set in step 5, once Render shows its addresses.

A free cluster is enough for a demo. It holds 0.5 GB, and its backups are only a private preview, so choose a paid cluster with backups before storing real company data.

## 3. Set up email

1. Choose a provider with SMTP and verify your sending domain there, including the SPF and DKIM records it gives you. Without them, messages are likely to land in spam.
2. Build the address: `smtps://USER:PASSWORD@HOST:465`, or `smtp://USER:PASSWORD@HOST:587`. Both are always encrypted.
3. URL-encode special characters in the user and password, for example `@` as `%40` and `/` as `%2F`.

## 4. Create the service

In Render choose **New > Blueprint** and pick the repository. It asks for:

| Setting | Value |
|---|---|
| `MONGODB_URI` | the connection string from step 2 |
| `SMTP_URL` | the address from step 3 |
| `MAIL_FROM` | `Syncora <no-reply@your-domain>`, on the domain you verified |

`JWT_SECRET` is generated for you. The first deploy is expected to stop at the database check until step 5 is done.

## 5. Let Render reach the database

1. In Render, open the service, go to its **Outbound** tab and copy the IP ranges.
2. In Atlas, add each one under **Network Access**. Avoid `0.0.0.0/0`, which lets the whole internet try to sign in.
3. In Render, choose **Manual Deploy**.

These ranges are shared with other Render customers in the region, so the database password still matters.

Before each release, Render runs `npm run check -w server`. It checks the settings, connects to the database, creates the collections and indexes, and signs in to the mail server. If anything fails, the log says what and the previous release keeps running.

## 6. Check the live site

1. Open `https://YOUR-SERVICE.onrender.com/api/health`. It should show `{"status":"ok"}`.
2. In the service's **Shell**, send yourself a message and check that it arrives, and not as spam:

   ```bash
   npm run check -w server -- --email you@example.com
   ```
3. Register your company on the site, then open the link in the email and enter your password to confirm it.
4. **Check the proxy count.** Under your account's sessions, compare the address shown with your real public IP. If they differ, raise `TRUST_PROXY` by one in Render, let it redeploy, sign out and in, and look again. Stop at the first value that matches. Too low, and all visitors share one rate limit; too high, and visitors can fake their address.
5. To use the platform admin pages, run this in the Shell:

   ```bash
   npm run super-admin -w server -- you@example.com
   ```

Demo data is not loaded, and the seed script refuses to run here. Anyone who can open the site can register a company.

## Google sign-in (optional)

Without this, the Google button says it is not available yet.

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project and fill in the consent screen. Choose **External** if people outside your own Google organization will sign in.
2. Create an OAuth client of type **Web application** with these authorized redirect URIs, using your real address in the second:
   - `http://localhost:5173/api/auth/google/callback`
   - `https://YOUR-ADDRESS/api/auth/google/callback`
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: in `server/.env` on your computer, and under **Environment** in Render. Restart the app.
4. While the consent screen is in testing, only the test users you list there can sign in. Publish it to open it to everyone.

Google sign-in opens existing accounts, so people sign up or accept an invitation first. The account is matched by its verified email the first time, and by Google's own ID after that. Only Gmail and Google Workspace addresses can be matched.

## Custom domain

Add it under **Settings > Custom Domains** in Render. Once it works, set `APP_URL` to it, for example `https://app.your-domain.com`. After that, sign in only at that address: requests from the old one are refused. If you use Google sign-in, add the new redirect URI in Google first.

## Later releases

Push to GitHub, then choose **Manual Deploy**. To publish every push, change `autoDeployTrigger` in `render.yaml`. To undo a release, use **Rollback** in Render. This does not undo changes to the data.

## Backups

`npm run backup -w server -- FILE` saves a checked copy, and the [deployment guide](docs/enterprise-audit/DEPLOYMENT_GUIDE.md) shows how to restore it. MongoDB's own tools work too. With the [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/) installed and your own IP allowed in Atlas, save a copy. The command asks for the password, so leave it out of the address:

```bash
mongodump --uri "mongodb+srv://USER@CLUSTER.mongodb.net/syncora" --gzip --archive=syncora-backup.gz
```

Test it by restoring into a separate database. This needs a database user who may write to `syncora_restore`:

```bash
mongorestore --uri "mongodb+srv://USER@CLUSTER.mongodb.net/" --gzip --archive=syncora-backup.gz --nsFrom "syncora.*" --nsTo "syncora_restore.*"
```

The file holds personal and salary data. Store it encrypted and outside the project folder.

## Limits

- **One instance only.** Rate limits are kept in memory. Add a shared store before raising `numInstances`.
- **Changing `JWT_SECRET`** ends current access tokens and stops authenticator codes from working. People then use a recovery code, or you run `npm run reset-two-step`. Change it if the secret may have leaked.
