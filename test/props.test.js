import test from 'node:test';
import assert from 'node:assert/strict';
import { browseProps, groupProps } from '../public/domain.js';
import { identity, playerIdentity } from '../public/matchup.js';

const rows = Array.from({ length: 307 }, (_, i) => ({ player: `Player ${String(i % 31).padStart(2, '0')}`,
  market: i % 2 ? 'points' : 'rebounds', side: i % 3 ? 'Over' : 'Under', point: i + 0.5,
  quotes: [{ book: `Book ${i}`, price: i % 2 ? 100 + i : -100 - i }] }));

test('hundreds of props remain reachable once each across bounded pages', () => {
  const visible = [];
  for (let page = 1; page <= 31; page++) {
    const result = browseProps(rows, { page });
    assert.equal(result.total, 307); assert.ok(result.rows.length <= 10);
    visible.push(...result.rows);
  }
  assert.equal(new Set(visible).size, rows.length);
  assert.deepEqual(new Set(visible), new Set(rows));
  assert.equal(browseProps(rows, { page: 999, size: 25 }).page, 13);
  assert.equal(browseProps(rows, { page: -1, size: 999 }).rows.length, 10);
});

test('combined filters, reset, sorting and empty results preserve exact quotes', () => {
  const filtered = browseProps(rows, { search: ' PLAYER 01 ', market: 'points', side: 'Over', size: 50 });
  assert.ok(filtered.total > 0);
  assert.ok(filtered.rows.every(r => r.player === 'Player 01' && r.market === 'points' && r.side === 'Over'));
  for (const sort of ['price', 'line', 'player']) {
    const result = browseProps(rows, { sort, size: 50 });
    for (let i = 1; i < result.rows.length; i++) {
      const a = result.rows[i - 1], b = result.rows[i];
      assert.ok(sort === 'price' ? a.quotes[0].price >= b.quotes[0].price : sort === 'line' ? a.point <= b.point : a.player.localeCompare(b.player) <= 0);
    }
  }
  const empty = browseProps(rows, { search: 'missing', page: 20 });
  assert.deepEqual([empty.total, empty.first, empty.last, empty.page], [0, 0, 0, 1]);
  assert.equal(browseProps(rows).total, 307);
  assert.equal(browseProps([{ ...rows[0], side: 'Yes' }], { side: 'Over' }).total, 1);
});

test('malformed provider fields do not break props or resolve inherited identity properties', () => {
  assert.deepEqual(groupProps({ bookmakers: [null, { title: 'Book', markets: [null, { key: 'points', outcomes: [null, { price: -110, name: 'Over', description: {}, point: 20 }] }] }] }), []);
  assert.deepEqual(groupProps({ bookmakers: {} }), []);
  for (const name of ['constructor', '__proto__', 'toString']) {
    assert.equal(playerIdentity(name).name, name);
    assert.equal(identity(name).name, name);
  }
});
