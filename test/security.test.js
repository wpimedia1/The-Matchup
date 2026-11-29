import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../server/api.js';
import { fighterPanel, marketTables } from '../public/fight-markets.js';

test('fighter names and bookmaker HTML payloads remain escaped in every market renderer', () => {
  const payload = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
  const fight = { away_team: payload, home_team: 'Other', bookmakers: [{ title: payload,
    markets: ['h2h', 'h2h_3_way', 'double_chance', 'spreads', 'h2h_lay'].map(key => ({ key, outcomes: [{ name: payload, price: 120, point: 1.5 }] })) }] };
  const html = fighterPanel(fight) + marketTables(fight);
  assert.doesNotMatch(html, /<img|<script|onerror="/);
  assert.match(html, /&lt;img/);
  assert.match(html, /&quot;/);
});

test('malicious API parameters, browser origins and write methods never reach the provider', async () => {
  let calls = 0;
  const dependencies = { apiKey: 'dummy-key', fetchImpl: async () => { calls++; throw new Error('Unexpected provider call'); } };
  for (const [path, init, status] of [
    ['/api/nba/odds?region=us&region=uk', {}, 400],
    ['/api/nba/odds?url=https://127.0.0.1', {}, 400],
    ['/api/nba/odds?apiKey=untrusted', {}, 400],
    ['/api/nba/events/..%2fprivate/props?markets=player_points', {}, 404],
    ['/api/nba/odds', { headers: { Origin: 'null' } }, 403],
    ['/api/nba/odds', { headers: { Origin: 'https://the-matchup.app.attacker.invalid' } }, 403],
    ['/api/nba/odds', { headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403],
    ['/api/nba/odds', { method: 'PUT', body: '{}' }, 405],
    ['/api/nba/odds', { method: 'DELETE' }, 405],
    ['/api/content', { method: 'POST', body: '{"title":"changed"}' }, 404],
  ]) {
    const response = await handleApi(new Request('https://the-matchup.app' + path, init), dependencies);
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.doesNotMatch(await response.text(), /dummy-key/);
  }
  assert.equal(calls, 0);
});
