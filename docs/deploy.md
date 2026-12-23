# Deploying react-audio-forge

Deployment is manual and owner-only. Nothing here runs on push or merge.

Address: `https://audio-forge.havv-tools.workers.dev` (Worker `audio-forge`, D1 database `audio-forge`).

## Local integration (Windows, no Docker)

```
pnpm install --ignore-workspace --allow-build "esbuild,workerd,!protobufjs"
pnpm forge:fetch            # forge.version = "local" copies ../../../rust/apps/audio-forge builds, the Worker included
pnpm build
pnpm exec wrangler d1 migrations apply audio-forge --local
pnpm exec wrangler dev --local --port 8798
# in another shell
# PowerShell: $env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:8798'; pnpm exec playwright test
# bash:       PLAYWRIGHT_BASE_URL=http://127.0.0.1:8798 pnpm exec playwright test
pnpm exec wrangler d1 execute audio-forge --local --command "SELECT * FROM daily_stats"
```

Ports: 4190 (preview), 8798 (wrangler), 5190 (dev). Never 5173.

`e2e/headers.spec.ts` runs only with `PLAYWRIGHT_BASE_URL`: `vite preview` does not send `public/_headers`.

## First deploy (owner), in this order

1. **Release the Rust repo** `havv-workspaces/rust-audio-forge`. In its GitHub settings create the environment `release` (deployment branches: `main` only, no required reviewers) and a ruleset protecting tags `refs/tags/v*`. Merge `dev` into `main` through a pull request (its CI must be green), then run **Actions > release** on `main`. The Release holds three tarballs (wasm, MP3 encoder, Worker), `SHA256SUMS` and build attestations.
2. **Deploy key for the private shared library.** Create a new SSH key pair, add the public half to `havv-workspaces/react-shared` as a read-only deploy key, and the private half to this repo as the Actions secret `REACT_SHARED_DEPLOY_KEY`. Delete the local private key file afterwards. The commit in `shared.lock` must be pushed to `react-shared`.
3. **Pin the release here**, on `dev`: put the tag (for example `v0.1.0`) in `forge.version`, run `pnpm forge:fetch --pin`, compare the hashes in `forge.sha256` with the Release page, then `pnpm forge:fetch`, and commit `forge.version` and `forge.sha256`. Until then CI fails on purpose: a runner cannot see this machine's Rust build.
4. **D1.** The database exists and its `database_id` is in `wrangler.toml` (an identifier, not a secret). Any `--remote` command and `wrangler deploy` touch production: only the owner or the Deploy workflow runs them. A fork must use its own database.
5. **Cloudflare token.** Dashboard > My Profile > API Tokens > Create Token (custom): `Account / Workers Scripts / Edit` and `Account / D1 / Edit`, limited to your account. In this repo add the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and create the environment `production` limited to `main`.
6. Merge `dev` into `main` through a pull request, then run **Actions > Deploy** on `main`. It runs the CI job, applies the D1 migrations with `--remote`, then `wrangler deploy`.
7. **Check the live site:** the page loads and converts a file, `curl -sI` on `/` shows the `Content-Security-Policy` header, `GET /api/events` answers 405, and after one visit the page opens again offline.

## The stem model (once, before the first deploy that has it)

`models.lock` pins the model by URL, size and SHA-256. The URL is the Release `model-htdemucs-1` of this repo, so the Release must exist before a deploy can build.

1. Create the environment `release` in this repo (deployment branches: `main` only).
2. Merge `dev` into `main` (a `workflow_dispatch` workflow runs only when it is on the default branch), then run **Actions > model** on `main`. It downloads the pinned export, checks it, patches it (`models/htdemucs/patch_f64.py`, then `fold_shapes.py`), checks the result against `models.lock` and publishes it with a build attestation. It refuses an existing tag.
3. Compare the SHA-256 on the Release page with `models.lock`, delete the local `.cache/models` and `dist/models` (a model already in `dist` is not fetched again), run `pnpm models:fetch`: it downloads from the Release and verifies the hash.

`pnpm build` cuts the model into parts of at most 24 MiB under `dist/models/htdemucs/`. `SKIP_MODELS=1` leaves it out (CI). The `build` job runs on `windows-latest`: the patched and folded file is reproduced byte for byte on Windows (Python 3.11), while a Linux run gave a different SHA-256 (run 51331525340; the job stopped there and published nothing). Do not change the pin to match another system.

## Shipping a change

Work on `dev` (CI green), pull request to `main`, then run **Actions > Deploy** on `main`. A change in the Rust repo reaches the site only through a new Release, then `forge.version` and `forge.sha256` here.

## What the counter stores

`POST /api/events` keeps, per day, the source format, the output format and whether it worked. No IP, user agent, file name or size. Rows older than 7 days are deleted by the daily cron (`27 3 * * *`).

```
wrangler d1 execute audio-forge --remote --command "SELECT day, src, dst, ok, failed FROM daily_stats ORDER BY day DESC"
```

## Limits to know

- `POST /api/events` is unauthenticated by design. The rate limit (300 per 60 s per Cloudflare location) slows a flood but does not cap a day: a determined sender can use up the free plan's daily Worker requests or D1 writes. Over those limits only the counter fails; conversion keeps working. The quotas are shared by every Worker of the account.
- Cloudflare redirects `/index.html` to `/`. The service worker removes the redirect mark from what it precaches (`src/sw/config.ts`), otherwise the app does not open offline.

## Dependency updates (Dependabot)

Weekly pull requests against `dev`, security updates against the default branch. Merging into `dev` publishes nothing. Merge only when CI is green.

A Dependabot run gets no Actions secrets, so its CI stops at the shared-library checkout. Either re-apply the update on `dev` yourself, or add `REACT_SHARED_DEPLOY_KEY` as a Dependabot secret too, knowing that newly proposed dependency code then runs in a job that holds that read-only key.
