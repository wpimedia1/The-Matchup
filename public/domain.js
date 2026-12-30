export function manualAverage(entry) {
  return entry?.source === 'Manual entry' && entry.value !== '';
}

export function displayAverage(entry, now = Date.now()) {
  if (!entry || entry.source === 'Manual entry' || entry.source === 'Sample average') return entry;
  // Saved automatic values from older app versions have no verified expiry.
  return Date.parse(entry.expiresAt) > now ? entry : { value: '', expired: true };
}

export function price(value) {
  return Number.isFinite(value) ? (value > 0 ? `+${value}` : String(value)) : '—';
}

export function quotes(books, market, name) {
  return (books || []).flatMap(book => (book.markets || [])
    .filter(item => item.key === market)
    .flatMap(item => (item.outcomes || [])
      .filter(outcome => outcome.name === name && Number.isFinite(outcome.price))
      .map(outcome => ({ ...outcome, book: book.title, updated: item.last_update || book.last_update }))));
}

// A quoted price is never detached from its point or bookmaker.
export function bestQuote(books, market, name) {
  return quotes(books, market, name).sort((a, b) => b.price - a.price)[0];
}

// A spread is indexed by the away team's signed line. Both totals share a
// threshold. Prefer a two-sided comparison with the widest book coverage.
export function gameLines(game, market) {
  if (!game) return [];
  const names = market === 'totals' ? ['Over', 'Under'] : [game.away_team, game.home_team];
  const lines = new Map();
  for (const [side, name] of names.entries()) {
    for (const quote of quotes(game.bookmakers, market, name)) {
      if (market !== 'h2h' && !Number.isFinite(quote.point)) continue;
      const point = market === 'h2h' ? null : market === 'spreads' && side === 1 ? -quote.point : quote.point;
      if (!lines.has(point)) lines.set(point, { point, offers: [[], []] });
      lines.get(point).offers[side].push(quote);
    }
  }
  const count = offers => new Set(offers.map(q => q.book)).size;
  return [...lines.values()].map(({ point, offers }) => {
    for (const list of offers) list.sort((a, b) => b.price - a.price || a.book.localeCompare(b.book));
    return { point, offers, coverage: Math.min(...offers.map(count)), books: count(offers.flat()) };
  }).sort((a, b) => b.coverage - a.coverage || b.books - a.books || a.point - b.point);
}

export function groupProps(data) {
  const groups = new Map();
  for (const book of Array.isArray(data?.bookmakers) ? data.bookmakers : []) for (const market of Array.isArray(book?.markets) ? book.markets : []) {
    if (typeof market?.key !== 'string' || typeof book.title !== 'string') continue;
    for (const outcome of Array.isArray(market.outcomes) ? market.outcomes : []) {
      if (!outcome || !Number.isFinite(outcome.price) || typeof outcome.name !== 'string' ||
          (outcome.description != null && typeof outcome.description !== 'string') ||
          (outcome.point != null && !Number.isFinite(outcome.point))) continue;
      const player = outcome.description || outcome.name;
      const key = JSON.stringify([market.key, player, outcome.name, outcome.point ?? null]);
      if (!groups.has(key)) groups.set(key, {
        market: market.key, player, side: outcome.name, point: outcome.point ?? null, quotes: [],
      });
      groups.get(key).quotes.push({ price: outcome.price, book: book.title,
        updated: market.last_update || book.last_update });
    }
  }
  return [...groups.values()].map(group => ({ ...group,
    quotes: group.quotes.sort((a, b) => b.price - a.price),
  })).sort((a, b) => a.player.localeCompare(b.player) || a.market.localeCompare(b.market) ||
    (a.point ?? 0) - (b.point ?? 0) || a.side.localeCompare(b.side));
}

// Browse loaded quotes only. Paging never changes a quote's line, side, or bookmaker.
export function browseProps(rows, { search = '', side = 'all', market = 'all', sort = 'market', page = 1, size = 10, marketOrder = [] } = {}) {
  const query = search.trim().toLocaleLowerCase();
  const filtered = rows.filter(row => row.player.toLocaleLowerCase().includes(query) &&
    (market === 'all' || row.market === market) &&
    (side === 'all' || row.side === side || row.side === (side === 'Over' ? 'Yes' : 'No')));
  const byPlayer = (a, b) => a.player.localeCompare(b.player);
  const byMarket = (a, b) => marketOrder.indexOf(a.market) - marketOrder.indexOf(b.market) || a.market.localeCompare(b.market);
  const byLine = (a, b) => (a.point ?? Infinity) - (b.point ?? Infinity);
  filtered.sort((a, b) => (sort === 'player' ? byPlayer(a, b) : sort === 'price' ? b.quotes[0].price - a.quotes[0].price : sort === 'line' ? byLine(a, b) : byMarket(a, b)) ||
    byMarket(a, b) || byPlayer(a, b) || byLine(a, b) || a.side.localeCompare(b.side));
  const pageSize = [10, 25, 50].includes(size) ? size : 10;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(pages, Math.max(1, Number.isInteger(page) ? page : 1));
  const start = (current - 1) * pageSize;
  return { rows: filtered.slice(start, start + pageSize), total: filtered.length,
    players: new Set(filtered.map(row => row.player)).size, page: current, pages,
    first: filtered.length ? start + 1 : 0, last: Math.min(start + pageSize, filtered.length) };
}
