# Staging checklist

Staging is a private rehearsal of the real site, with its own server, database and secrets. It shows a **Staging** badge, puts `[Staging]` in email subjects and is hidden from search engines. It refuses to start on a database without `staging` in its name, so it cannot use the real one.

**Cost:** Render's smallest paid server, [$7 a month](https://render.com/pricing) when checked in December 2026. The free plan blocks email. A free MongoDB database is enough. Your email provider may charge.

**Keep passwords and connection strings out of chat, code and Git.** Type them only into the services themselves.

## 1. GitHub

- [ ] Create an empty **private** repository on [GitHub](https://github.com/new), without a README.
- [ ] Connect it, with your own address:

  ```bash
  git remote add origin https://github.com/YOU/syncora.git
  ```
- [ ] Upload the code:

  ```bash
  git push -u origin main
  ```
- [ ] Open the **Actions** tab. Wait until both jobs, `checks` and `browser`, are green. This is their first run on GitHub.

## 2. Database

- [ ] In [MongoDB Atlas](https://cloud.mongodb.com), create a **new project** called `Syncora staging`. A project can hold only one free cluster, and a separate project keeps staging away from real data.
- [ ] Create a **free** cluster, in Singapore if offered.
- [ ] Under **Database Access**, add a user with a generated password and these two roles only:
  - `readWrite` on `syncora_staging`
  - `readWrite` on `syncora_staging_restore_test`, for the restore test in step 7
- [ ] Copy the connection string, fill in the user and password, and add the database name:
  `mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/syncora_staging?retryWrites=true&w=majority`

Atlas pauses a free cluster after 30 days without connections. You can resume it there.

## 3. Email

- [ ] Choose a provider that offers SMTP, and verify a domain you own, with its SPF and DKIM records.
- [ ] Note the address: `smtps://USER:PASSWORD@HOST:465`. Write special characters URL-encoded, for example `@` as `%40`.

Staging sends **real** emails. Use only your own addresses as customers and employees.

## 4. Render

- [ ] In [Render](https://dashboard.render.com), choose **New > Blueprint** and pick the repository.
- [ ] Set **Blueprint Path** to `render.staging.yaml`. If you leave it empty, Render sets up the real site instead.
- [ ] Check that the only service listed is `syncora-staging`.
- [ ] Fill in the three values it asks for:

  | Setting | Value |
  |---|---|
  | `MONGODB_URI` | from step 2 |
  | `SMTP_URL` | from step 3 |
  | `MAIL_FROM` | `Syncora Staging <no-reply@your-domain>` |

- [ ] Apply. **The first deploy fails at the database check. That is expected**, because Atlas does not let Render in yet.
- [ ] Open the service, go to its **Outbound** tab and copy the IP ranges. Add each one in Atlas under **Network Access**. Do not use `0.0.0.0/0`.
- [ ] Choose **Manual Deploy** and wait until it is live.

From now on, each push to `main` is published to staging after its GitHub checks pass.

## 5. First check

- [ ] On your computer, with the address Render shows:

  ```bash
  npm run smoke -w server -- https://YOUR-STAGING-ADDRESS --stage staging
  ```

  All 9 checks should pass. It changes nothing on the site.
- [ ] In the service's **Shell** on Render, send yourself an email. It should arrive, and not in spam:

  ```bash
  npm run check -w server -- --email you@your-domain
  ```

## 6. Try it as a business

- [ ] Register a company, open the email link and enter your password.
- [ ] **Account > Where you are signed in** shows your real public IP address. If not, raise `TRUST_PROXY` by one in Render, sign in again and stop at the first value that matches.
- [ ] Turn on two-step verification, sign out and sign in with a code.
- [ ] Invite two people, using your own other addresses: a finance manager and an employee.
- [ ] Import a few leads, turn one into a deal, send a quotation, accept it and win the deal.
- [ ] Create the project, issue an invoice, email it and record a part payment. Open the PDF.
- [ ] As the employee: check in, ask for leave. As the administrator: approve it.
- [ ] Set a salary, prepare a payroll, and approve it as the finance manager.
- [ ] The financial report shows the amounts you entered.
- [ ] As the employee, `/app/crm/leads` says that you have no access.
- [ ] Try it on a real phone, and in Safari and Firefox.

## 7. Rehearse trouble

- [ ] **Restore.** In the Render Shell, save the database, restore it beside the original and compare them. The original is only read:

  ```bash
  npm run backup -w server -- --rehearse
  ```

  This also shows whether the free cluster supports what a backup needs. MongoDB's pages do not say clearly.
- [ ] **Alerts.** In Render, open **Integrations > Notifications**, set your email and choose **Only failure notifications**. It reports failed deploys and an unhealthy service.
- [ ] **Outage.** Remove Render's IP ranges in Atlas for a few minutes, and restart the service if it stays up. The alert should arrive. Put them back, and the site should recover.
- [ ] **Undo a release.** Use **Rollback** in Render, run the check from step 5, then deploy the latest version again.
- [ ] **Logs.** Search the service's logs for `"level":"error"`. Only the outage should appear.

## 8. Decide

Staging has done its job when every box is ticked. Before real customers, there is still the list in [PRODUCTION_READINESS.md](docs/enterprise-audit/PRODUCTION_READINESS.md), including account deletion and an independent security test.

The real site uses `render.yaml` and [DEPLOYMENT.md](DEPLOYMENT.md), with a **different** database, email password and secrets.

**To stop paying:** delete the service in Render, disconnect the Blueprint, and delete the Atlas project.

## If something fails

| What you see | Usual cause |
|---|---|
| `FAILED Settings` in the deploy log | The line names the setting. `MONGODB_URI` must contain `syncora_staging` |
| `FAILED Database` | Render's IP ranges are missing in Atlas, or the password is not URL-encoded |
| `FAILED Email` | Wrong SMTP address or password, or the sending domain is not verified |
| "Syncora is not reachable" on every page | The site is opened at an address other than `APP_URL`. The "Own address" check shows this |
| Nothing deploys after a push | The GitHub checks failed or are still running |
