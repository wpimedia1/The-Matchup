# Deploying The Matchup

Repository: https://github.com/wpimedia1/The-Matchup

Production domain: `https://the-matchup.app`. Keep the frontend and `/api/*` on
one HTTPS origin. The root is a league-selection homepage; `/nba/`, `/nfl/` and `/mma/`
serve the interactive dashboards.

## Node hosting

Use a current security release of Node 22 (22.19+), 24 or 26. The container uses Node 26 LTS.
Install/check command: `npm ci --ignore-scripts && npm run check && npm test`.
Start command: `npm start`. Health check: `/api/health`.

Set these in the host's environment settings:

| Variable | Value |
| --- | --- |
| `ODDS_API` | Secret from your local `.env`; enter through the host's secret interface |
| `HOST` | `0.0.0.0` |
| `PORT` | Host-assigned port, or `4173` |
| `NODE_ENV` | `production` |

Never commit `.env` or provide the key as a public build variable. The service
must run the backend; a static export cannot supply live odds or averages.
Without `ODDS_API`, sample mode works and live requests fail safely.

## Containers

`Dockerfile` uses an immutable Node image reference and copies only the runtime
files. `.dockerignore` allowlists the build context and excludes credentials.
The image runs as the unprivileged `node` user and has a health check.

```sh
docker compose up --build -d
```

Compose reads `ODDS_API` from your local ignored `.env` or shell environment.
The service is bound to `127.0.0.1:4173`, has a read-only filesystem, no Linux
capabilities, and a small temporary filesystem. Put a maintained TLS reverse
proxy in front of it. If a managed host assigns ports directly, use the image
with its own environment/port configuration instead of this local Compose map.

Point `the-matchup.app` to the chosen host only after its custom-domain setup
provides the required DNS records. Enable HTTPS, redirect HTTP, set HSTS at
the edge, and preserve the public Host header through the proxy. Avoid adding
a dangling DNS record before the hosting service is bound to the domain.

## Cloudflare

Cloudflare Pages Functions can execute backend code in the Workers runtime.
Cloudflare Workers with Static Assets supports the frontend and API in one
deployment and is the recommended Cloudflare target for this project.

`wrangler.jsonc` deploys `worker/index.js` and an allowlisted static build. The
Worker and Node server share API validation and credential handling. Requests
first run the Worker for canonical-host and path redirects, then `/api/*` uses
the shared API handler and other requests use the static asset binding. This
means static page requests also invoke the Worker under Cloudflare platform
accounting. Security headers apply to both. The build deletes stale output before copying public files.

```sh
npm ci --ignore-scripts
npm run check:cloudflare
npm run deploy
```

For Git integration, select `wpimedia1/The-Matchup`, production branch `main`,
root directory `/`, and deploy command `npm run deploy`. Wrangler's build hook
runs `npm run build:cloudflare`; no separate build command is required. Disable
preview builds to keep production credentials away from unreviewed branches.
Production uses `the-matchup.app`; `www.the-matchup.app` must also route to the
Worker so it can redirect to the apex. The former production `workers.dev`
hostname redirects permanently to the canonical domain. Disable version preview
URLs in production so historical versions do not become duplicate public sites.
Custom-domain bindings live in the Cloudflare dashboard and are not managed by
this repository. The Node host relies on its HTTPS reverse proxy for protocol
redirects; it does not trust arbitrary forwarded-protocol headers.

Set `ODDS_API` under **Worker Settings → Variables and Secrets** with type
**Secret**, then deploy the setting. This is a runtime secret, not a build
variable. GitHub Actions and Cloudflare build commands do not need the key.
For local Worker development, use the ignored `.dev.vars` or `.env`, then run
`npm run dev:cloudflare`. Never commit either credentials file.

### Public statistics refresh

The [Refresh public statistics workflow](https://github.com/wpimedia1/The-Matchup/actions/workflows/stats.yml)
is scheduled at 10:41 and 22:41 UTC. GitHub may delay scheduled starts. Run
**both** once on main before serving live averages. To recover a single league,
choose **Run workflow** on main and select **nba** or **nfl**. For local
generation, use `npm run stats:build -- nba` or `npm run stats:build -- nfl`.

Each league has its own job and concurrency group. One failed job does not
cancel its sibling. After short download retries, a failed build gets two more
attempts with waits of at least one and three minutes. Longer rate-limit waits
are respected up to five minutes, then deferred to the next scheduled run.
Partial downloads and empty teams fail before publication. Each publisher
stages only its 30 NBA or 32 NFL team files and preserves the other league.
If pushes race, the losing job retries against the latest branch up to twice.
Verify the individual job logs, the new `stats-data` commits and the dates
returned by the two averages endpoints.

The Worker caches matching team summaries for up to an hour. After 36 hours
it flags a delay and rechecks after five minutes on the next request. At 48
hours it rejects expired data, rechecks the source and returns HTTP 503 with
`Retry-After: 300` if fresh data is unavailable. A previously validated team
pair can cover temporary network failures only until its original expiry.
Earlier matchup dates never include later games. The Node backend continues
calculating directly from season files. These jobs never call the odds provider.

References: [Pages Functions](https://developers.cloudflare.com/pages/functions/),
[Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/),
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

## Release checks

- CI, CodeQL, and container checks must pass for the exact commit.
- Confirm `/api/health` reports `configured: true` without returning credentials.
- Confirm `/.env`, `/server/index.js`, and private files return 404.
- Check NBA/NFL schedule, props, averages, mobile layout, and the browser console.
- Check the MMA fight board, region selection, seven market types when offered,
  exact round/handicap lines, lay ordering and expandable bookmaker quotes.
- Check Home, NBA, NFL and MMA metadata and sitemap entries. Keep GitHub's About
  description/topics, README usage/API documentation and asset notices aligned
  with the released sports and features.
- Keep production credentials out of pull-request previews and CI.
- Deploy reviewed commits; keep the previous version available for rollback.
