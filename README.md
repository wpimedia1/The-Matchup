# The Matchup

[![CI](https://github.com/wpimedia1/The-Matchup/actions/workflows/ci.yml/badge.svg)](https://github.com/wpimedia1/The-Matchup/actions/workflows/ci.yml)
[![CodeQL](https://github.com/wpimedia1/The-Matchup/actions/workflows/codeql.yml/badge.svg)](https://github.com/wpimedia1/The-Matchup/actions/workflows/codeql.yml)

Open-source project: **The Matchup**. Live site: **https://the-matchup.app**. Choose a league on the homepage, or open `/nba/`, `/nfl/`, or `/mma/` directly.

Compare NBA and NFL game lines, player props and recent averages, plus MMA fight winners, round totals, handicaps and exchange prices. All three dashboards share a navy sports design and load current odds only when requested. NBA/NFL support computed and personal averages; MMA uses fight-specific markets without player game-log averages.

## Run locally

Use Node.js 22.19 or newer for the development tools. CI covers Node 22, 24 and 26. The container uses Node 26 LTS. The Node server needs no third-party runtime dependencies or build step.

```powershell
npm start
```

Open **http://127.0.0.1:4173**. For automatic server restarts while editing, use `npm run dev`. Refresh the browser after frontend edits.

The existing root `.env` is read by Node on startup:

```dotenv
ODDS_API=your_key_here
PORT=4173
HOST=127.0.0.1
```

The supplied `.env` has been preserved. Set environment variables directly on a hosting platform; pre-existing process environment variables take precedence over `.env`. `.env.example` documents the variable names without credentials.

## Using the desk

- Choose [NBA](https://the-matchup.app/nba/), [NFL](https://the-matchup.app/nfl/) or [MMA](https://the-matchup.app/mma/) from the homepage. Navigation between NBA and NFL retains each board, selection, and session estimate; browser Back/Forward is supported. MMA opens its separate fight dashboard.
- Each league opens its clearly labeled sample matchup; no odds requests happen automatically. The homepage loads no dashboard JavaScript and makes no API requests.
- Load a schedule, or load schedule + lines. Nothing polls the odds provider automatically.
- Use **Find a matchup** for team/date filters. Select a matchup, choose markets, and load props. **More markets** expands all available options. Visible result controls filter by player, loaded market and side; sort by market, player, price or line. Both sides are shown by default. Browse 10, 25 or 50 rows per page without another API request; every loaded quote remains reachable.
- Each prop row compares prices at the **same player, market, side, and line**. Expand a price to see all returned bookmakers. Phones show the price and recent average together underneath the player and line.
- The scoreboard and game table start with the most widely quoted two-sided spread and total, ranked by coverage of the less quoted side, then total bookmakers. Change the away spread or game total to see other thresholds. Each side shows the best price at that line. A missing side stays blank with a “No quote” label.
- Compute averages using public game logs. The server reads the newest two published NBA seasons and the current/prior NFL seasons. It excludes future records and duplicate games, skips NBA DNPs, and uses regular-season NFL records. Ambiguous player matches remain blank. Partial source failures, older records, and available game counts are shown.
- Choose **Edit**, then **Save** to store a personal average in this browser. **Cancel** or Escape discards changes. Manual values stay synchronized across a player's over/under rows. **Compute averages** updates calculated values and preserves personal ones. Save a blank entry to clear a manual value. NBA/NFL and live/sample values remain separate. Old manual averages from the original pages can still be imported on the same browser origin.
- Automatic averages display a warning if the last refresh is more than 36 hours old. They expire at 48 hours. Select **Compute averages** to retry or **Edit** to use a personal value. Calculations saved before expiry tracking was introduced need to be computed again.
- Sample mode preserves the original illustrative fixtures, adds NFL scoreboard examples, and is clearly labeled. Sample props exist only for the first original fixture in each league; they do not pretend to be current rosters. Demonstration averages are explicitly labeled illustrative and can be edited. Live averages still use the backend.
- The editable quota and remaining figure are a **session estimate**, not a shared account balance. The original suggestion of three prop markets is retained without introducing a new hard cap. There are no new app usage limits, billing rules, or automatic refreshes.

### MMA fight odds

- Choose a bookmaker region, or **All regions**, then **Load fight board** to retrieve upcoming fights and two-way winner prices. Select a fight, then **Load all fight markets** for its available prices.
- The dashboard groups seven supported market types into **Winner**, **Rounds**, **Handicap** and **Exchange**: two-way winner, three-way result, double chance, total rounds, alternate total rounds, fighter handicap and exchange lay odds. Availability varies by fight and bookmaker; an unsupported or unlisted market is shown as unavailable rather than invented.
- Over/Under prices share the same round threshold. Main and alternate totals stay separate; handicap prices retain their fighter and signed line. Expand a price to see bookmaker offers and update times. Lower lay odds mean lower liability for the same backer stake.
- Changing region resets the board so prices from different regions are not mixed. **Sample fight** restores clearly labeled fictional data. MMA has no computed or manual last-10 averages.

## Backend and security

The browser talks only to same-origin endpoints. Only the backend reads `ODDS_API` and calls The Odds API. Keys are excluded from client files, client requests, error bodies, and server logging. Successful provider responses are defensively redacted as well.

Only explicit public application routes and allowlisted image/font files from `public/assets` are served. The asset list is built from regular files with restricted names and extensions at server startup; restart after adding assets. The project root, source HTML originals, server code, `.env`, and dotfiles are not a public static directory. Content Security Policy, anti-framing, MIME-sniffing protection, same-origin resource policy, and browser cross-site request rejection are enabled. Upstream host, sports, regions, markets, query keys, and event IDs are constrained; callers cannot turn the backend into an arbitrary URL proxy. Errors do not forward provider bodies or request URLs. Tests use fake credentials.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/health` | Readiness and whether live data is configured; never returns the key |
| `GET /api/mma/odds` | MMA fight board with two-way winner prices. Accepts a bookmaker region or `all`. |
| `GET /api/mma/events/:id/markets` | Winner, three-way result, double chance, main and alternate rounds, handicap and exchange lay prices for a fight. |
| `GET /api/:league/events` | Schedule, where league is `nba` or `nfl` |
| `GET /api/:league/odds?region=us` | Moneyline, spread, total |
| `GET /api/:league/events/:id/props?region=us&markets=player_points` | Allowlisted league-specific prop markets |
| `POST /api/:league/averages` | JSON `{ players, markets, teams: [awayTeam, homeTeam], before: ISODate }` |

The odds endpoints return `{ data, usage: { last }, fetchedAt }`. Averages include game counts, dates, source and partial-coverage status. Cloudflare adds `expiresAt` and `delayed`. Automatic averages return HTTP 503 with a retry interval when no usable data is available. The [statistics workflow](DEPLOYMENT.md#public-statistics-refresh) refreshes NBA and NFL summaries independently twice a day. The Node backend processes season files directly. Odds calls remain user-triggered.

## Hosting

See [DEPLOYMENT.md](DEPLOYMENT.md) for Cloudflare Workers, Node/container deployment, secrets, and the production domain. GitHub hosts the source repository; GitHub Pages cannot run the API backend.

Cloudflare uses `npm run deploy` with `ODDS_API` in the Worker's runtime secret store. The static build copies only allowlisted public files. For Node hosting, use `npm start`; set `HOST=0.0.0.0`, the host's assigned `PORT`, and secret `ODDS_API` in the host's environment settings. Put the app behind HTTPS and preserve the original Host header through any reverse proxy. Never serve this project's root directory.

No sign-in or database is required for this public read-only site. Manual averages are local to each visitor's browser. Public server access is deliberate; cross-site browser checks are not authentication.

## Checks

Low-risk Dependabot updates merge automatically after successful checks.
This covers Wrangler patches and minor updates, plus digest-only refreshes
of the same Node 26 image. Routine updates skip owner review requests.
Workflow changes, major upgrades, failures and stalled updates get human review.
See [the eligibility rules, notifications and pause controls](SECURITY.md#automatic-dependency-maintenance).

```powershell
npm run check
npm test
npm run security:check
```

Tests cover secret/file exposure, endpoint and origin validation, provider failures, all four public pages, NBA/NFL props, MMA market grouping and lay ordering, pagination/filtering, injection payload escaping, quoted CSV parsing, ambiguous identities, DNP filtering, deduplication, date boundaries, and fewer-than-ten-game samples. See [AUDIT.md](AUDIT.md) for the security/SEO review and `design-qa.md` for earlier design verification.

## Sources

The browser uses compressed WOFF2 fonts. To regenerate them from the bundled Barlow originals, install `fonttools[woff]` and run `python scripts/encode-font-assets.py`. Deployment uses the checked-in files.

The exact selected visual reference is `design/option3-reference.png`. Team logos and player portraits are local ESPN assets; file-level source URLs are recorded in `public/assets/sources.json`. The NBA/NFL stadium panoramas and MMA arena artwork were generated for this design. Barlow and Barlow Condensed are locally hosted under the SIL Open Font License (`public/assets/font-license.txt`). `scripts/fetch-design-assets.mjs` refreshes public identity assets without accessing `.env`.

- [The Odds API v4 documentation](https://the-odds-api.com/liveapi/guides/v4/)
- [Current hoopR NBA loader](https://github.com/sportsdataverse/hoopR/blob/main/R/load_nba.R) and [player box score release](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_player_boxscores)
- [nflverse player stats release](https://github.com/nflverse/nflverse-data/releases/tag/stats_player) and [game dates](https://github.com/nflverse/nfldata/blob/master/data/games.csv)

The two original HTML files remain at the project root for reference. Their deprecated direct-browser data integrations are replaced by the backend adapters.

## Open source

Original code is [MIT licensed](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for image, font, trademark, and data attribution; those rights are not granted by the code license. Contributions are welcome through pull requests; see [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## Search and sharing

The shared page renderer supplies unique titles, descriptions, canonical URLs, visible H1 headings, Open Graph/social-card metadata, and factual JSON-LD before JavaScript runs. `/robots.txt` references `/sitemap.xml`, which lists only the four public canonical pages. Unknown pages return a branded HTTP 404 with noindex; API errors stay JSON. `/.well-known/security.txt` points to private vulnerability reporting. See [SEO.md](SEO.md) for validation and Search Console setup.

The original typographic social preview and raster icons can be regenerated with `python scripts/build-brand-assets.py` (developer-only dependency: Pillow). They are checked in; deployment does not require Python.

Arena images are delivered as WebP. Run
`python scripts/encode-stadium-assets.py` with Pillow to regenerate the NBA/NFL
copies from their checked-in PNG originals. After `npm ci --ignore-scripts`,
run `node scripts/build-stadium-previews.mjs` to rebuild the 900 and 1440 pixel
responsive versions for the home cards and dashboards. The MMA WebP is checked in directly;
the encoder does not regenerate it. This developer utility is not part of
deployment or the runtime container.
