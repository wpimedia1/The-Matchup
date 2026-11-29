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
