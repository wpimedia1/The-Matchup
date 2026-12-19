import test from 'node:test';
import assert from 'node:assert/strict';
import { bestQuote, gameLines, groupProps, price } from '../public/domain.js';
import { calculateAverages, loadRows, parseCSV, statValue } from '../server/stats.js';
import { LEAGUES } from '../public/leagues.js';

test('game lines compare matching sides, retain alternatives and show missing offers honestly', () => {
  const book = (title, point, total, away, home) => ({ title, markets: [
    { key: 'spreads', outcomes: [{ name: 'A', point, price: away }, { name: 'B', point: -point, price: home }] },
    { key: 'totals', outcomes: [{ name: 'Over', point: total, price: away }, { name: 'Under', point: total, price: home }] }
  ] });
  const game = { away_team: 'A', home_team: 'B', bookmakers: [
    book('First', -4, 212.5, -105, -110), book('Second', -4, 212.5, -115, -100),
    book('Third', -3.5, 213.5, 115, 120), book('Fourth', -2, 211, null, 140),
  ] };
  for (const market of ['spreads', 'totals']) {
    const lines = gameLines(game, market);
    assert.equal(lines.length, 3);
    assert.deepEqual(lines[0].offers.map(list => list[0].book), ['First', 'Second']);
    assert.deepEqual(lines[0].offers.map(list => list[0].point), market === 'spreads' ? [-4, 4] : [212.5, 212.5]);
    assert.equal(lines[1].offers[0][0].price, 115);
    assert.equal(lines[2].offers[0].length, 0);
    assert.equal(lines[2].offers[1][0].price, 140);
  }
});

test('public stats recover from a transient failure and flag empty seasons as incomplete', async () => {
  let attempts = 0;
  const data = await loadRows(LEAGUES.nba, async url => {
    if (url.startsWith('https://api.github.com/')) {
      if (++attempts === 1) return new Response('', { status: 503 });
      return Response.json({ assets: [{ name: 'player_box_2025.csv' }, { name: 'player_box_2024.csv' }] });
    }
    return new Response(url.endsWith('2025.csv') ? 'game_id,points\nA,7' : 'game_id,points\n');
  });
  assert.equal(attempts, 2);
  assert.equal(data.partial, true);
  assert.equal(data.rows.length, 1);
  await assert.rejects(loadRows(LEAGUES.nba, async () => new Response('', { status: 404 })), /HTTP 404/);
});

test('prop comparisons keep different lines separate, with matching prices and books', () => {
  const book = (title, point, value) => ({ title, markets: [{ key: 'player_points', outcomes: [{ name: 'Over', description: 'A Player', point, price: value }] }] });
  const rows = groupProps({ bookmakers: [book('Book A', 20.5, -110), book('Book B', 21.5, 120), book('Book C', 20.5, -105)] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].point, 20.5); assert.equal(rows[0].quotes[0].book, 'Book C');
  assert.equal(rows[1].point, 21.5); assert.equal(rows[1].quotes[0].price, 120);
  assert.deepEqual(groupProps({}), []);
});
test('American odds ordering and game lines preserve bookmaker attribution', () => {
  const books = [{ title: 'A', markets: [{ key: 'spreads', outcomes: [{ name: 'Team', point: 2.5, price: -110 }] }] },
    { title: 'B', markets: [{ key: 'spreads', outcomes: [{ name: 'Team', point: 3.5, price: 105 }] }] }];
  const best = bestQuote(books, 'spreads', 'Team');
  assert.equal(best.point, 3.5); assert.equal(best.price, 105); assert.equal(best.book, 'B');
  assert.equal(price(-110), '-110'); assert.equal(price(110), '+110'); assert.equal(price(null), '—');
});
test('CSV parser supports quoted fields, commas, quotes, newlines and empty values', () => {
  assert.deepEqual(parseCSV('\uFEFFname,note,value\r\n"A, Player","A ""quote""\nnext",0\r\nOther,,\r\n'),
    [{ name: 'A, Player', note: 'A "quote"\nnext', value: '0' }, { name: 'Other', note: '', value: '' }]);
});
test('last ten averages deduplicate games, exclude DNP/future entries and retain prior-season games', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ athlete_display_name: 'A Player', athlete_id: '1',
    game_id: `g${i}`, game_date: `2024-12-${String(i + 1).padStart(2, '0')}`, minutes: '30', points: String(i + 1), rebounds: '2', assists: '3' }));
  rows.push({ ...rows[11] }, { ...rows[11], game_id: 'dnp', game_date: '2024-12-13', did_not_play: 'true', points: '100' },
    { ...rows[11], game_id: 'future', game_date: '2099-01-01', points: '100' });
  const result = calculateAverages(LEAGUES.nba, { players: ['A Player'], markets: ['player_points', 'player_points_rebounds_assists'], teams: ['Boston Celtics', 'Los Angeles Lakers'], before: '2025-01-01' }, rows)[0];
  assert.equal(result.values.player_points.games, 10); assert.equal(result.values.player_points.average, 7.5);
  assert.equal(result.values.player_points_rebounds_assists.average, 12.5);
  assert.equal(result.latestGame, '2024-12-12');
});
test('ambiguous initial/surname matches stay blank instead of merging players', () => {
  const rows = ['John', 'James'].map((name, i) => ({ player_display_name: `${name} Smith`, player_id: String(i), team: 'BUF', game_id: `g${i}`, gameday: '2024-12-01', season_type: 'REG', passing_yards: '200' }));
  const result = calculateAverages(LEAGUES.nfl, { players: ['J. Smith'], markets: ['player_pass_yds'], teams: ['Buffalo Bills', 'Kansas City Chiefs'], before: '2025-01-01' }, rows)[0];
  assert.deepEqual(result.values, {}); assert.equal(result.reason, 'Ambiguous player match');
});
test('NFL averages use regular-season completed records and show fewer than ten games honestly', () => {
  const rows = [{ player_id: '1', player_display_name: 'Josh Allen', team: 'BUF', game_id: 'one', gameday: '2024-12-01', season_type: 'REG', passing_yards: '250' },
    { player_id: '1', player_display_name: 'Josh Allen', team: 'BUF', game_id: 'post', gameday: '2024-12-02', season_type: 'POST', passing_yards: '400' }];
  const result = calculateAverages(LEAGUES.nfl, { players: ['J. Allen'], markets: ['player_pass_yds'], teams: ['Buffalo Bills', 'Kansas City Chiefs'], before: '2025-01-01' }, rows)[0];
  assert.equal(result.values.player_pass_yds.average, 250); assert.equal(result.values.player_pass_yds.games, 1);
  assert.equal(statValue({ carries: '0' }, 'rush_attempts', 'nfl'), 0);
  assert.equal(statValue({ points: '', rebounds: '2', assists: '3' }, 'PRA', 'nba'), null);
});
