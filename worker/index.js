import { handleApi, HttpError } from '../server/api.js';
import { resolveSnapshotAverages } from '../server/snapshots.js';
import { redirectTarget } from '../server/routing.js';

const snapshotCache = new Map();
export async function loadSnapshotAverages(league, request, fetchImpl = fetch) {
  const snapshots = await Promise.all([...new Set(request.teams.map(team => league.teams[team]))].map(async team => {
    const key = `${league.id}/${team}`, cached = snapshotCache.get(key);
    if (cached && Date.now() - cached.at < 3600000) return cached.data;
    // Repository, branch, and origin are fixed; team is selected from the league allowlist.
    const url = new URL('https://raw.githubusercontent.com');
    url.pathname = `/wpimedia1/The-Matchup/stats-data/${league.id}/${encodeURIComponent(team)}.json`;
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(15000), redirect: 'manual' });
    if (!response.ok) throw new HttpError(503, 'Recent averages are temporarily unavailable. Please try again later or enter an average manually.');
    const data = await response.json();
    // The published team summaries are small; do not retain raw season files here.
    if (data.schema !== 1 || data.league !== league.id || data.team !== team || !Array.isArray(data.players)) throw new Error('Invalid statistics snapshot.');
    snapshotCache.set(key, { at: Date.now(), data }); return data;
  }));
  return resolveSnapshotAverages(league, request, snapshots);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url), redirect = redirectTarget(url);
    if (redirect) return new Response(null, { status: 308, headers: { Location: redirect, 'Strict-Transport-Security': 'max-age=31536000' } });
    if (!url.pathname.startsWith('/api/')) {
      // Static Assets serves its physical error document as a successful page.
      // Keep direct requests for that document consistent with unknown URLs.
      const errorDocument = /^\/404(?:\.html|\/(?:index(?:\.html)?)?)?$/.test(url.pathname);
      const asset = await env.ASSETS.fetch(errorDocument ? new Request(new URL('/404', url), request) : request);
      const html = asset.headers.get('content-type')?.startsWith('text/html');
      // Preview/custom aliases must not create indexable copies of production.
      if (!errorDocument && !html && asset.status !== 404 && url.hostname === 'the-matchup.app') return asset;
      const response = new Response(asset.body, { status: errorDocument ? 404 : asset.status, headers: asset.headers });
      if (response.status === 404 || url.hostname !== 'the-matchup.app') response.headers.set('X-Robots-Tag', 'noindex');
      // Keep the delivered HTML free of automatic edge-injected analytics.
      if (html) response.headers.set('Cache-Control', `${asset.headers.get('cache-control') || 'public, max-age=0, must-revalidate'}, no-transform`);
      if (response.status === 404) response.headers.set('Cache-Control', 'no-store, no-transform');
      return response;
    }
    const response = await handleApi(request, { apiKey: typeof env.ODDS_API === 'string' ? env.ODDS_API.trim() : '', averagesImpl: loadSnapshotAverages });
    response.headers.set('Strict-Transport-Security', 'max-age=31536000');
    return response;
  },
};
