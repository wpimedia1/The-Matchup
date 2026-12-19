# The Matchup release checks

## December 19, 2026

The dependency review covered all five outstanding Dependabot updates. [PR
#20](https://github.com/wpimedia1/The-Matchup/pull/20) synchronized CodeQL
init and analysis at 4.39.7, grouped future updates, upgraded setup-node
and Wrangler, and moved the container to a current Node 26 LTS image. [PR
#21](https://github.com/wpimedia1/The-Matchup/pull/21) brought Wrangler to
4.175.0. Node 22, 24 and 26, container, CodeQL and Cloudflare deployment checks
passed. GitHub's [CodeQL advisory](https://github.com/github/codeql-action/security/advisories/GHSA-r4rr-x8p7-qv2x)
concerns registry and external repository credentials. The workflow did not
configure those inputs. No exposure of a production key was identified.

The [statistics refresh](https://github.com/wpimedia1/The-Matchup/actions/runs/50533749669)
completed successfully after adding recovery for temporary public-source
errors and rejecting empty snapshots. Local generation produced all 30 NBA
and 32 NFL summaries. These retries only cover public statistics downloads.

### Public dashboard findings

1. **Home and navigation.** Balanced the home heading, increased contrast
   over arena artwork and reduced the mobile card height. The four bundled
   fonts now total 159,660 bytes in WOFF2, down from 435,716 bytes in TTF.
2. **Matchup selection.** Team names could be clipped by the diagonal panels
   and overlap the center heading. The new layout sizes text and logos to the
   available space. Chrome checks exercised all 62 team labels at eight widths
   from 320 through 1680 pixels. Contrast now uses relative luminance.
3. **Game lines.** Independent best-price selection previously put unlike
   thresholds on the same row. Spreads now pair opposite signed points and
   totals pair equal points. Visitors can select other lines already loaded.
   Regression tests cover alternative thresholds and one-sided quotes.
4. **Player props.** A phone visitor previously had to scroll sideways for
   bookmaker prices and averages. The same rows now reflow into comparisons
   that show both values. The mobile actions move next to market selection.
   Browser tests covered player filtering, keyboard entry and cancellation,
   pagination, loaded state and switching region. Date-only logs retain their
   source calendar date across time zones.
5. **MMA.** Checked region changes, live board, fight selection, detailed
   markets and sample recovery. Market coverage varies per bookmaker.

Checks use Chromium emulation and observed provider responses. They do not
establish compatibility with every device, a full assistive-technology
certification, or Google's indexing decisions. No analytics or new usage
limits were added.

## Previous security and SEO audit — November 24–29, 2026

## Scope and conclusion

Reviewed the Node server, Cloudflare Worker/static build, NBA/NFL/MMA rendering,
manual averages, prop browsing, repository workflows and production public
routes. Checked source and responses, exercised Chrome with controlled data,
ran regression tests, dependency scanning and repository security checks.
This is a scoped application review, not an independent penetration test or a
guarantee against undiscovered vulnerabilities.

The reported editable text was the intentional manual-average input. It saved
on every keystroke and looked like ordinary data. No general content editor,
server content-write endpoint or shared persistence was found. The owner
confirmed that other page text was unaffected. This was an accidental-editing
and data-presentation defect; the observed behavior does not establish a
critical security vulnerability.

## Findings and changes

| Finding | Impact | Resolution |
| --- | --- | --- |
| Averages looked like text but saved edits immediately | Medium usability/data integrity; local to one browser | Read-only text until Edit; explicit Save/Cancel; Escape cancels; visible browser-local explanation. Existing storage keys preserved. |
| Hundreds of props rendered in one continuous table | High usability impact | Visible player/market/side filters, four sort orders, counts, page selection, Previous/Next, 10/25/50 rows. Both sides visible by default; no loaded quotes discarded. |
| Compute averages overflowed at 320px | Medium mobile usability | Controls wrap; verified at 320, 390 and 1440px. Wide comparison tables scroll within their own container. |
| Scoreboard accessible names omitted the visible abbreviations/date/lines | Accessibility defect affecting speech navigation | Visible text remains in the accessible name, supplemented by full team names. |
| Identity lookups could resolve inherited object properties | Low robustness issue with unusual provider names | Own-property lookups and regression tests for reserved property names. |
| Malformed nested prop fields could break rendering | Low availability/robustness issue | Reject invalid nested collections, numeric lines and non-string names when grouping props. |
| Stored average records were accepted without shape/value checks | Low local robustness issue | Validate records before displaying them; keep valid saved values and legacy import support. |
| Cloudflare served the physical `/404.html` document with HTTP 200 after URL normalization | Medium technical SEO defect (soft 404) | Worker explicitly returns 404/noindex/no-store for direct error-document URLs and their variants. |
| MMA release documentation was incomplete | Medium documentation accuracy | Updated GitHub About description/topics, MMA usage and market guidance, asset attribution, contributor instructions and deployment/PR checklists. The original release had updated the README introduction/API table and SEO page list but missed these remaining surfaces. |

## Security checks

- **Editing boundary:** no `contenteditable` elements on the live NBA page;
  the three original sample average inputs were reproduced. Editing the new
  form sends no request. Save changes browser storage only. Cancel and reload
  persistence were exercised, including synchronization across both sides.
- **Injection:** NBA/NFL create text nodes for names, books and user data.
  A malicious image/event-handler payload in a 307-prop browser fixture remained
  literal text and created no image or script execution. MMA's HTML renderers
  escape provider strings; regression tests cover fighter and book payloads
  across winner, three-way, double-chance, handicap and exchange markets.
- **Credentials:** runtime-only server key, ignored `.env`, allowlisted build,
  sanitized provider failures, defensive response redaction, no frontend key
  input. Staged-source scanning compares against the local secret without
  printing it. CI uses fake credentials. No secrets were found in the scans.
- **API boundary:** fixed provider origin/sport mapping, endpoint/market/region
  allowlists, duplicate/unknown-query rejection, cross-site browser rejection,
  bounded JSON average requests, validated teams/players and manual redirects.
  Tests prove rejected requests do not contact the provider. Unsupported
  content-write routes return 404; PUT/DELETE odds requests return 405.
- **Response protections:** CSP has no unrestricted inline script permission;
  JSON-LD uses exact hashes. HTTPS/HSTS, frame denial, nosniff, restrictive
  permissions and no-referrer are present. API/errors use noindex; API data is
  not cached. HTML no-transform prevents automatic edge HTML injection.
- **Private paths:** real 404s for `.env`, `.git/config`, package and server
  source paths; API errors remain JSON. There is no project-root static mount.
- **Supply chain:** npm audit found zero known advisories in the installed
  dependency tree. No third-party runtime packages. Actions are commit-pinned,
  PR permissions are read-only by default and production secrets are absent
  from PR tests. Main requires Node 22/24, Container and CodeQL checks with
  strict branch protection and administrator enforcement. GitHub secret
  scanning/push protection and security updates are enabled; no open CodeQL or
  secret-scanning alerts were returned during this review.

The API is deliberately public. Same-origin browser checks are not
authentication and cannot prevent direct HTTP clients from calling public
endpoints. No new quota or rate limit was introduced. Browser storage is a
visitor-controlled convenience, not a trusted source for shared statistics.

## SEO and accessibility checks

- Four canonical pages: `/`, `/nba/`, `/nfl/`, `/mma/`. Unique titles,
  descriptions, one stable H1, self-canonicals and consistent social metadata.
- Structured data is valid JSON with factual WebSite/WebPage/BreadcrumbList
  relationships and canonical URLs. Raw HTML includes the schema and its CSP
  hash. No invented events, ratings or organization claims.
- Public introductions, headings, navigation and methodology are in initial
  HTML. The homepage needs no dashboard JavaScript. NBA/NFL interactive tables
  need JavaScript; this is stated by the noscript message. Pages open with
  labeled samples; crawling/opening and local edits do not load paid odds.
- Sitemap contains exactly the four canonical pages. Prop filters and pages
  are browser UI state, not indexable fixture/filter URLs. This preserves the
  agreed tool-page SEO model instead of publishing sample event pages.
- Final production robots.txt allows public pages/assets, discourages `/api/`
  and references the canonical sitemap. HTTP, www and the old workers.dev
  address permanently redirect with paths/queries retained. Domain settings
  were inspected through their responses; no DNS changes were needed.
- Unknown/private URLs return branded HTML with true 404 and noindex.
  security.txt points to private reporting and expires November 1, 2027.
- Browser checks cover direct loads, history, keyboard editing, responsive
  layouts and non-executable provider text. A 307-row fixture confirms that
  filtering/pagination never detach prices from their player/market/side/line.
- Local mobile Lighthouse on the updated NBA page initially reported 100 for
  performance, accessibility, best practices and SEO (LCP 0.9s, CLS 0.037).
  Its additional unscored label diagnostic exposed the scoreboard issue above,
  which was fixed. Local scores are not production or field measurements.

## Limits and follow-up

Search Console ownership, indexing decisions, selected Google canonicals,
search traffic and field Core Web Vitals were not available for this review.
Lighthouse/metadata checks cannot establish ranking or indexing. No backlink
or competitor audit was performed. Broad infrastructure intrusion, Cloudflare
account IAM and the upstream provider itself are outside this application audit.

1. Owner: verify the Domain property `the-matchup.app` in Search Console and
   submit [the sitemap](https://the-matchup.app/sitemap.xml). Inspect all four
   URLs and review indexing and field Core Web Vitals when data is available.
2. Maintain the existing security/dependency checks and renew security.txt
   before November 2027.
3. Keep public methodology and sample/live labels accurate as features grow.
   Add substantive, sourced explanatory content only where it serves users;
   do not create thin fixture pages solely for search.

References used: [OWASP DOM XSS prevention](https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html),
[Google SEO starter guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide),
[Google JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics).
