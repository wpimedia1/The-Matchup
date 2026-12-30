import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LEAGUES } from '../public/leagues.js';
import { loadRows, NBA_RELEASE_URL } from '../server/stats.js';
import { buildLeague, statsFetch } from '../scripts/build-stats.mjs';
import { publishStats } from '../scripts/publish-stats.mjs';
import { displayAverage, manualAverage } from '../public/domain.js';

test('GitHub release credentials stay on the exact metadata request and cannot follow redirects', async () => {
  const send = statsFetch('test-only', async (url, options) => ({ url, options }));
  const init = { headers: { Accept: 'application/json' } };
  const { options } = await send(NBA_RELEASE_URL, init);
  assert.equal(options.headers.Authorization, 'Bearer test-only');
  assert.equal(options.redirect, 'manual');
  for (const other of [NBA_RELEASE_URL + '/other', 'https://github.com/releases/file.csv',
    'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv']) {
    assert.equal((await send(other, init)).options.headers.Authorization, undefined);
  }
});

test('NBA recovers from a 403 and incomplete season, honoring the server retry delay', async () => {
  const waits = [];
  let calls = 0;
  const league = { ...LEAGUES.nba, teams: { 'Boston Celtics': 'BOS' } };
  const summaries = await buildLeague(league, async selected => {
    assert.equal(selected.id, 'nba');
    return loadRows(selected, async url => {
      if (url === NBA_RELEASE_URL) {
        calls++;
        if (calls === 1) return new Response('', { status: 403, headers: { 'Retry-After': '90' } });
        return Response.json({ assets: [{ name: 'player_box_2025.csv' }, { name: 'player_box_2024.csv' }] });
      }
      if (calls === 2 && url.endsWith('2024.csv')) return new Response('', { status: 503, headers: { 'Retry-After': '30' } });
      return new Response('game_id,game_date,athlete_display_name,team_abbreviation,points\nA,2024-10-01,Alex Player,BOS,22');
    });
  }, delay => waits.push(delay));
  assert.deepEqual(waits, [90000, 180000]);
  assert.equal(summaries.get('BOS').players[0].values.player_points.average, 22);
});

test('league attempts are independent and bounded even when an upstream never recovers', async () => {
  const calls = { nba: 0, nfl: 0 };
  const load = async league => {
    calls[league.id]++;
    if (league.id === 'nba') return { partial: true };
    return { rows: [{ game_id: '1', gameday: '2025-01-01', season_type: 'REG', player_display_name: 'QB One', team: 'BUF', passing_yards: 210 }] };
  };
  const results = await Promise.allSettled([LEAGUES.nba, { ...LEAGUES.nfl, teams: { 'Buffalo Bills': 'BUF' } }]
    .map(league => buildLeague(league, load, async () => {})));
  assert.deepEqual(results.map(r => r.status), ['rejected', 'fulfilled']);
  assert.deepEqual(calls, { nba: 3, nfl: 1 });
  const workflow = await readFile(new URL('../.github/workflows/stats.yml', import.meta.url), 'utf8');
  assert.match(workflow, /fail-fast: false/);
  assert.match(workflow, /group: public-statistics-\$\{\{ matrix.league \}\}/);
});

test('isolated Git publications retain the other league and refuse incomplete replacements', async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'matchup-stats-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const remote = join(tmp, 'origin.git');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('init', '--bare', '--quiet', remote);
  const tree = path => git('--git-dir', remote, 'rev-parse', 'stats-data:' + path);
  const publish = async (id, version, omit) => {
    const dir = await mkdtemp(join(tmp, 'build-'));
    await mkdir(join(dir, id));
    await writeFile(join(dir, 'README.md'), 'Public statistics');
    await writeFile(join(dir, id, 'other.txt'), 'must never be published');
    const generatedAt = new Date().toISOString();
    for (const team of Object.values(LEAGUES[id].teams)) {
      if (team === omit) continue;
      await writeFile(join(dir, id, team + '.json'), JSON.stringify({
        schema: 1, league: id, team, generatedAt, players: [{ version }],
      }));
    }
    await publishStats(id, dir, remote);
  };
  await publish('nba', 1);
  const nba = tree('nba');
  await publish('nfl', 1);
  assert.equal(tree('nba'), nba);
  const nfl = tree('nfl');
  await assert.rejects(publish('nba', 2, 'BOS'), /ENOENT/);
  assert.equal(tree('nba'), nba);
  await publish('nba', 2);
  assert.notEqual(tree('nba'), nba);
  assert.equal(tree('nfl'), nfl);
  const paths = git('--git-dir', remote, 'ls-tree', '-r', '--name-only', 'stats-data').split('\n');
  assert.equal(paths.length, 63);
  assert.ok(paths.every(name => name === 'README.md' || /^(nba|nfl)\/[A-Z0-9]+\.json$/.test(name)));
});

test('automatic values expire while manual, zero and illustrative averages stay usable', () => {
  const at = Date.parse('2026-11-01T09:00:00Z');
  const auto = { value: '20', source: 'nflverse', expiresAt: new Date(at).toISOString() };
  assert.equal(displayAverage(auto, at - 1), auto);
  assert.equal(displayAverage(auto, at).expired, true);
  assert.equal(displayAverage({ ...auto, expiresAt: undefined }, at).value, '');
  const manual = { value: '0', source: 'Manual entry' };
  assert.equal(displayAverage(manual, at), manual);
  assert.ok(manualAverage(manual));
  assert.equal(manualAverage({ ...manual, value: '' }), false);
  assert.equal(displayAverage({ value: '14', source: 'Sample average' }, at).value, '14');
});
