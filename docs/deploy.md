# Deploy on Coolify (online trial)

Every push to `main`: `.github/workflows/deploy.yml` runs the unit and end-to-end tests; only when all pass it calls Coolify's deploy webhook (GitHub secrets `COOLIFY_WEBHOOK` and `COOLIFY_TOKEN`, a Coolify API token with *deploy* permission only). Coolify then builds the `Dockerfile` from the latest `main` and replaces the container. Keep Coolify's own *Auto deploy* off, so an untested push is never deployed.

## Speed: nothing is downloaded again when it did not change
- **Image build (Coolify):** `package.json` + `package-lock.json` are copied and `npm ci` runs before the code is copied, so Docker reuses that layer from its cache while they are unchanged. Keep *Disable build cache* **off** in Coolify.
- **Tests (GitHub Actions):** `node_modules` is cached by the hash of `package-lock.json` (`npm ci` is skipped on a cache hit); the tests run inside Microsoft's Playwright image (browser and its Linux libraries already inside); its tag in `deploy.yml` must match `@playwright/test` in `package-lock.json` (the workflow checks it).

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
5. **Auto deploy:** on.
6. **Webhooks → Manual Git Webhooks → GitHub:** copy the webhook URL and set a *GitHub Webhook Secret* (any long random text). Save.

## One-time setup in GitHub
Repository → Settings → Webhooks → Add webhook:
- Payload URL: the Coolify URL from step 6 · Content type: `application/json` · Secret: the same text · *Just the push event* · Active.
- Check: Recent Deliveries shows a green ✓ for the ping.

## Health
`GET /healthz` (always open, no password) → `{"ok":true}`. The container reports *healthy* from it.
