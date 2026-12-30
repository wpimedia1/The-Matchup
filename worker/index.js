import { handleApi, HttpError } from '../server/api.js';
import { resolveSnapshotAverages, snapshotExpiry } from '../server/snapshots.js';
import { redirectTarget } from '../server/routing.js';

const snapshotCache = new Map();
export async function loadSnapshotAverages(league, request, fetchImpl = fetch, cache = snapshotCache) {
  const teams = [...new Set(request.teams.map(team => league.teams[team]))];
  const key = team => league.id + '/' + team;
  const signal = AbortSignal.timeout(15000);
  const previous = teams.map(team => cache.get(key(team)));
  const now = Date.now();
  // Never mix a cached team with a different publication after a refresh.
  if (previous.every(entry => entry && now < entry.recheckAt && now < snapshotExpiry(entry.data, now)) &&
      previous.every(entry => entry.data.generatedAt === previous[0].data.generatedAt)) {
    return resolveSnapshotAverages(league, request, previous.map(entry => entry.data), now);
  }

  async function readTeam(team, bypass) {
    const url = new URL('https://raw.githubusercontent.com');
    url.pathname = `/wpimedia1/The-Matchup/stats-data/${league.id}/${encodeURIComponent(team)}.json`;
    // Recheck an expired or inconsistent publication once without reusing the CDN copy.
    if (bypass) url.searchParams.set('refresh', String(Math.floor(Date.now() / 300000)));
    const response = await fetchImpl(url, { signal, redirect: 'manual' });
    if (!response.ok) throw new Error('Summary unavailable');
    const data = await response.json();
    if (data.schema !== 1 || data.league !== league.id || data.team !== team ||
        !Array.isArray(data.players) || !data.players.length) throw new Error('Invalid summary');
    return data;
  }

  let expired = false;
  try {
    let snapshots = await Promise.all(teams.map(team => readTeam(team, false)));
    expired = snapshots.some(s => snapshotExpiry(s) <= Date.now());
    if (expired || snapshots.some(s => s.generatedAt !== snapshots[0].generatedAt)) {
      snapshots = await Promise.all(teams.map(team => readTeam(team, true)));
    }
    const result = resolveSnapshotAverages(league, request, snapshots);
    const recheckAt = Date.now() + (result.delayed ? 300000 : 3600000);
    for (const data of snapshots) cache.set(key(data.team), { data, recheckAt });
    return result;
  } catch {
    // Keep a previously verified pair usable only within the same 48-hour limit.
    if (previous.every(Boolean)) {
      try { return resolveSnapshotAverages(league, request, previous.map(entry => entry.data)); }
      catch { /* An expired or mismatched pair must stay unavailable. */ }
    }
    throw new HttpError(503, expired
      ? 'The latest game logs are over 48 hours old. Try computing averages again in a few minutes.'
      : 'Recent game logs are temporarily unavailable. Try computing averages again in a few minutes.');
  }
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
