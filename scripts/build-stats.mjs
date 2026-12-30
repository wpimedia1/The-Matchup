import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { LEAGUES } from '../public/leagues.js';
import { loadRows, NBA_RELEASE_URL } from '../server/stats.js';
import { createSnapshots } from '../server/snapshots.js';

const base = new URL('../dist/stats/', import.meta.url);

// Only the release listing at this exact GitHub API URL receives the job token.
// Season files follow download redirects without any authentication header.
export function statsFetch(token, fetchImpl = fetch) {
  return (url, init) => {
    if (!token || url !== NBA_RELEASE_URL) return fetchImpl(url, init);
    return fetchImpl(url, { ...init, redirect: 'manual',
      headers: { ...init.headers, Authorization: 'Bearer ' + token } });
  };
}

export async function buildLeague(league, load, pause = sleep) {
  const delays = [60000, 180000];
  for (let attempt = 0; ; attempt++) {
    try {
      const data = await load(league);
      if (data.partial) throw Object.assign(new Error('Incomplete statistics download'), { retryAfterMs: data.retryAfterMs });
      const snapshots = createSnapshots(league, data);
      for (const [team, snapshot] of snapshots) {
        if (!/^[A-Z0-9]+$/.test(team)) throw new Error('Invalid team filename');
        if (!snapshot.players.length) throw new Error(`Empty ${league.label} team snapshot for ${team}`);
      }
      console.log(`${league.label}: ${snapshots.size} complete team summaries generated from ${data.rows.length} public game logs.`);
      return snapshots;
    } catch (error) {
      if (attempt >= delays.length) throw error;
      const delay = Math.max(delays[attempt], error.retryAfterMs || 0);
      // Defer a long rate limit to the next scheduled job instead of exhausting the runner.
      if (delay > 300000) throw error;
      console.warn(`${league.label} refresh attempt ${attempt + 1} failed. Retrying in ${Math.ceil(delay / 1000)} seconds.`);
      await pause(delay);
    }
  }
}

async function writeLeague(league) {
  const download = statsFetch(process.env.STATS_RELEASE_TOKEN);
  const snapshots = await buildLeague(league, config => loadRows(config, download));
  const directory = new URL(league.id + '/', base);
  await mkdir(directory, { recursive: true });
  for (const [team, snapshot] of snapshots) {
    await writeFile(new URL(team + '.json', directory), JSON.stringify(snapshot));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const selected = process.argv[2];
  if (selected !== undefined && !['nba', 'nfl'].includes(selected)) throw new Error('Expected nba or nfl');
  const leagues = selected ? [LEAGUES[selected]] : Object.values(LEAGUES);
  const results = await Promise.allSettled(leagues.map(writeLeague));
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error(result.reason.message);
      process.exitCode = 1;
    }
  }
  await writeFile(new URL('README.md', base), '# The Matchup public statistics\n\nGenerated team-level recent-form summaries from SportsDataverse / hoopR and nflverse. No odds, credentials, or user data. Updated by the protected main-branch workflow.\n');
}
