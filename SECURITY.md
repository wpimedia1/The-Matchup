# Security policy

## Reporting a vulnerability

Report suspected vulnerabilities privately using
[GitHub's vulnerability reporting form](https://github.com/wpimedia1/The-Matchup/security/advisories/new).
Do not post secrets or exploit details in public issues. Include the affected
commit, reproduction steps using a dummy key, and the expected impact.

The current `main` branch is the supported version. Security updates are
delivered through reviewed pull requests and automated checks.

## Credential boundary

- `ODDS_API` belongs only in the hosting platform's secret store or a local,
  ignored `.env`. Never put it in browser JavaScript, build arguments, screenshots,
  GitHub Pages, repository variables, or committed configuration.
- Tests and CI use fake keys and do not need production secrets.
- Static files are explicitly allowlisted. The server does not expose the
  project root, dotfiles, original HTML dashboards, or server source.
- The proxy validates endpoints, query keys, regions, leagues, and markets.
  Provider errors are sanitized, and successful responses redact the server key.
- Same-origin browser checks and CSP reduce browser abuse. This is a public
  API, not an authenticated service; these checks do not stop direct HTTP clients.
- The existing usage controls are retained. No new application quota or rate
  limit is imposed by this security setup.

## Deployment

Use HTTPS at the hosting edge, with HTTP-to-HTTPS redirects and HSTS. Preserve
the public Host header when reverse proxying. Keep Node on a supported security
release. The supplied container runs as an unprivileged user; Compose adds a
read-only filesystem, drops capabilities, and binds to loopback for a local
TLS reverse proxy. Do not enable request URL/body logging that captures secrets.

Cloudflare uses an allowlisted static build and a Worker with a runtime secret.
Public vulnerability-reporting details are also available at
`https://the-matchup.app/.well-known/security.txt`; renew its expiry before
November 2027. Page structured data uses specific CSP hashes; unrestricted
inline scripts remain disabled. API and error responses are marked `noindex`,
which is a crawler instruction, not an access-control mechanism.
Builds and pull requests never receive `ODDS_API`. Automatic preview builds
should remain disabled. Worker observability is disabled to avoid collecting
request data by default. NBA and NFL statistics jobs run from main and publish
only derived public summaries. Each has contents write access to update the
statistics branch. The NBA job authenticates only the fixed GitHub release
metadata request with its temporary job token and rejects redirects there.
Public CSV downloads carry no token. Neither job needs production secrets.
The separate
maintenance job below can merge a checked update. Runtime statistics downloads use a fixed HTTPS
repository origin and validated team paths, rejecting redirects and stale data.

If a credential is ever committed, revoke/rotate it immediately. Deleting it
from the newest revision does not remove it from history or clones.

## Repository protections

CI uses commit-pinned official Actions, read-only permissions by default,
fake credentials, and no `pull_request_target` execution. CodeQL is granted only
the permissions needed to publish findings. Dependabot maintains Actions and
container references. `npm run security:check` scans the Git index, rejects
credential files, checks high-confidence token patterns, and compares staged
content against local `.env` secret values without printing them. This is an
additional guard, not a guarantee that every possible secret format is detected.

## Automatic dependency maintenance

After CI or CodeQL succeeds on a Dependabot branch, the maintenance workflow
checks open updates against current main. A daily retry handles delayed scan
results and rebases. Manual runs are read-only, including optional replay of
a past PR. Both jobs read their policy from a specific main commit. Neither
checks out or executes PR files, restores caches, or uses a personal token.

Only a single verified Dependabot commit from this repository is eligible.
Wrangler patch and minor upgrades must change only the pinned development
version and registry lockfile. The Node 26 container can refresh its digest
without changing the image tag or any other instruction. Workflow edits,
major upgrades, new install hooks and application changes need human review.

The job requires successful Node 22, 24 and 26 tests, container verification,
CodeQL analysis and its separate scanning result. Other checks on the same
commit must also succeed. GitHub must report a clean, current merge state.
The job requests a squash for that exact SHA and cannot bypass branch rules.
It never submits an approval. Use a `hold`, `do-not-merge` or `manual-review`
label to exclude an update. Turning off **Allow auto-merge** in repository
settings pauses automatic merging and routes updates to manual review.

### Review notifications

Only the root `package.json`, `package-lock.json` and `Dockerfile` defer
automatic code-owner requests. All other paths retain the default owner.
After CI or CodeQL finishes, including failures, a separate job with read-only
access to repository contents can request the owner's review. It checks PRs
that touch only the three listed files, including contributor PRs. It requests
review for changes outside the automatic policy, failed checks and conflicts.
Routine pending checks and automatic rebases stay quiet. The job also checks
daily and escalates unresolved PRs once they are at least 24 hours old.
It skips drafts, the owner's own PRs and previous review requests or reviews.
Keep this workflow enabled while the three CODEOWNERS exceptions are in place.

## Asset maintenance utility

`scripts/fetch-design-assets.mjs` is an explicit developer utility, not an API
endpoint or install hook, and is not included in the runtime container. It
intentionally writes downloaded images/fonts and JSON-escaped identity/source
metadata. Downloads are restricted to specific HTTPS ESPN CDN and Google Fonts
paths, reject redirects, validate local filenames and player IDs, enforce a
10 MiB asset bound, and verify image/font signatures. Network-to-file findings
for these intended writes should be reviewed in this context, not suppressed
globally. This asset size bound does not change API usage controls.
