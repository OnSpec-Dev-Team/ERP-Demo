# Deploy on Coolify (online trial)

Every push to `main` runs `.github/workflows/deploy.yml`: unit tests → end-to-end tests → if all pass, it calls Coolify, which builds the `Dockerfile` from the latest `main` and replaces the container.

## Speed: nothing is downloaded again when it did not change
- **Image build (Coolify):** `package.json` + `package-lock.json` are copied and `npm ci` runs before the code is copied, so Docker reuses that layer from its cache while they are unchanged. Keep *Disable build cache* **off** in Coolify.
- **Tests (GitHub Actions):** `node_modules` is cached by the hash of `package-lock.json` (`npm ci` is skipped on a cache hit); the test browser is cached by the Playwright version.

## Data
- The database is the folder `/app/data` (JSON files + uploaded files). It must be a **persistent volume**: deploys then keep everything the engineers entered.
- Empty volume on first start → the fake sample data is created once. Later deploys never touch it.
- Start again from fresh sample data: stop the app, delete the volume in Coolify, deploy.
- Backup: Coolify volume backup, or copy the folder out of the container.

## One-time setup in Coolify
1. **+ New → Application → Private repository (GitHub App)** → `OnSpec-Dev-Team/ERP-Demo`, branch `main`, build pack **Dockerfile**.
2. **Ports exposes:** `3100`. **Domain:** your trial address (Coolify issues the HTTPS certificate).
3. **Persistent storage → Volume mount:** destination path `/app/data`.
4. **Environment variables:** `DEMO_PASSWORD` = the trial password (login name `onspec`, or set `DEMO_USER`). Without it the site is open to anyone with the address.
5. **Turn off Coolify's own auto deploy** on push (General → Automatic deployment), so only tested commits are deployed.
6. **Webhooks:** copy the *Deploy Webhook* URL. **Keys & Tokens → API tokens:** create a token with *deploy* permission.

## One-time setup in GitHub
Repository → Settings → Secrets and variables → Actions → New repository secret:
- `COOLIFY_WEBHOOK` = the Deploy Webhook URL
- `COOLIFY_TOKEN` = the API token

Until both are set, the workflow still runs the tests and skips the deploy with a warning.

## Health
`GET /healthz` (always open, no password) → `{"ok":true}`. The container reports *healthy* from it.
