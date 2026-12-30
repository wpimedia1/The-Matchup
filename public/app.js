import { PAGES, updatePageMetadata } from './site.js';
import { LEAGUES } from './leagues.js';
import { groupProps, browseProps, price, displayAverage, manualAverage } from './domain.js';
import { sampleEvents, sampleProps, SAMPLE_AVERAGES } from './sample.js';
import { renderScoreboard, renderMatchup, playerIdentity, image } from './matchup.js';

const $ = id => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const dateTime = value => new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dateLabel = value => new Date(value).toLocaleDateString([], {
  weekday: 'short', month: 'short', day: 'numeric',
  // A date-only game log represents a calendar day, not midnight UTC in the visitor's zone.
  ...(/^\d{4}-\d{2}-\d{2}$/.test(value) ? { timeZone: 'UTC' } : {}),
});
const dayKey = value => { const d = new Date(value); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const states = Object.fromEntries(Object.entries(LEAGUES).map(([key, config]) => [key, {
  config, events: [], selected: null, rows: [], sample: false, loaded: false, region: 'us', updated: null,
  markets: config.markets.slice(0, 3).map(([market]) => market), playerSearch: '', side: 'all', marketFilter: 'all', sort: 'market', page: 1, pageSize: 10, expandedMarkets: false, request: 0, propRequest: 0,
  loading: false, propsLoading: false, avgsLoading: false, status: '', error: false, propStatus: '', propError: false,
}]));
let active = states[document.body.dataset.league] || states.nfl, used = 0, storage = {}, storageWarning = false;
try { storage = JSON.parse(localStorage.getItem('aao_combined_averages') || '{}'); if (!storage || typeof storage !== 'object' || Array.isArray(storage)) storage = {}; } catch { storage = {}; }

function saveStorage() {
  try { localStorage.setItem('aao_combined_averages', JSON.stringify(storage)); }
  catch { storageWarning = true; }
}
function avgKey(state, market, player) { return JSON.stringify([state.sample ? 'sample' : 'live', state.config.id, state.selected, market, player]); }
function getAverage(state, row) {
  const key = avgKey(state, row.market, row.player);
  if (Object.hasOwn(storage, key)) {
    const entry = storage[key];
    if (entry && typeof entry === 'object' && (entry.value === '' ||
        (typeof entry.value === 'string' && Number.isFinite(Number(entry.value)) && Number(entry.value) >= 0))) return displayAverage(entry);
  }
  // Import old manual values when the original pages used this same browser origin.
  if (!state.sample) try {
    const legacy = JSON.parse(localStorage.getItem(state.config.id === 'nba' ? 'aao_avgs_nba' : 'aao_avgs') || '{}');
    const value = legacy?.[`${state.selected}|${row.market}|${row.player}`];
    if (value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0) {
      return storage[key] = { value: String(value), source: 'Manual entry' };
    }
  } catch { /* Old storage may be unavailable or malformed. */ }
  const demo = state.sample && SAMPLE_AVERAGES[row.player]?.[row.market];
  return demo !== false && demo !== undefined ? { value: String(demo), source: 'Sample average' } : null;
}
function setStatus(id, message, error = false) {
  $(id).textContent = message;
  $(id).classList.toggle('error', error);
}
function renderQuota() {
  const quota = Math.max(1, Number.parseInt($('quota').value, 10) || 500);
  $('used').textContent = used;
  $('remaining').textContent = quota - used;
}
async function api(path, options = {}) {
  let response;
  try { response = await fetch(path, { ...options, signal: AbortSignal.timeout(120000) }); }
  catch { throw new Error('The server could not be reached. Please try again.'); }
  const result = await response.json().catch(() => ({ error: 'The server returned an unexpected response.' }));
  if (!response.ok) throw new Error(result.error || 'Data could not be loaded.');
  used += Math.max(0, result.usage?.last || 0); renderQuota();
  return result;
}
function selectedGame(state = active) { return state.events.find(game => game.id === state.selected); }
function resetDetail(state) {
  state.selected = null; state.rows = []; state.playerSearch = ''; state.side = 'all'; state.marketFilter = 'all'; state.page = 1; state.expandedMarkets = false; state.propStatus = ''; state.propError = false;
  state.propRequest++; state.propsLoading = false; state.avgsLoading = false;
}
function leagueSwitch(key) {
  active = states[key];
  $('team-search').value = ''; $('region').value = active.region;
  for (const tab of document.querySelectorAll('a[data-league]')) {
    const selected = tab.dataset.league === key;
    tab.classList.toggle('active', selected);
    if (selected) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
  }
  updatePageMetadata(key);
  $('league-kicker').textContent = `${active.config.label} MATCHUP CENTER`;
  if (!active.loaded) { loadSample(); return; }
  renderDates(); renderAll();
}
function renderDates() {
  const old = $('date-filter').value;
  $('date-filter').replaceChildren(new Option('All dates', 'all'));
  const dates = new Map(active.events.map(game => [dayKey(game.commence_time), game.commence_time]));
  for (const [key, date] of [...dates].sort((a, b) => a[0].localeCompare(b[0]))) $('date-filter').add(new Option(dateLabel(date), key));
  $('date-filter').value = dates.has(old) ? old : 'all';
}
function renderAll() {
  const s = active;
  $('mode-label').classList.toggle('sample', s.sample);
  $('mode-label').textContent = s.sample ? 'SAMPLE DATA · NOT LIVE ODDS' : s.loaded ? 'LIVE DATA · ON DEMAND' : 'LIVE DATA · READY TO LOAD';
  $('load-events').disabled = s.loading;
  $('load-odds').disabled = s.loading;
  $('board-updated').textContent = s.updated ? `Loaded ${new Date(s.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · Local time` : 'Times in your timezone';
  setStatus('board-status', s.status || 'Choose a schedule to get started. Load lines when you want to compare the books.', s.error);
  renderGames(); renderSelected(); renderMarkets(); renderProps();
}
function renderGames() { renderScoreboard(active, selectGame, loadSample); }
function selectGame(id) {
  if (active.selected === id) { $('props-section').scrollIntoView(); return; }
  resetDetail(active); active.selected = id;
  active.markets = active.config.markets.slice(0, 3).map(([market]) => market);
  active.propStatus = '';
  if (active.sample) {
    active.rows = groupProps(sampleProps(active.config.id, selectedGame(), active.markets));
    active.propStatus = active.rows.length ? 'Sample props · Illustrative prices and rosters.' : 'This sample matchup has no player props. Select Sample data to return to the example with props.';
  }
  renderGames(); renderSelected(); renderMarkets(); renderProps();
}
function renderSelected() { renderMatchup(active); }
function renderMarkets() {
  const s = active, host = $('markets'); host.replaceChildren();
  $('market-controls').disabled = !s.selected || s.propsLoading;
  for (const [key, label] of s.config.markets.filter(([key], index) => s.expandedMarkets || index < 3 || s.markets.includes(key))) {
    const pill = el('label', 'market-pill'), input = el('input'); input.type = 'checkbox'; input.value = key; input.checked = s.markets.includes(key);
    input.addEventListener('change', () => {
      s.markets = input.checked ? [...new Set([...s.markets, key])] : s.markets.filter(market => market !== key);
      updatePropButtons();
    });
    pill.append(input, document.createTextNode(label)); host.append(pill);
  }
  const more = el('button', 'market-more', s.expandedMarkets ? 'Fewer markets' : 'More markets');
  more.type = 'button'; more.setAttribute('aria-expanded', String(s.expandedMarkets));
  more.addEventListener('click', () => {
    s.expandedMarkets = !s.expandedMarkets;
    renderMarkets();
    const target = s.expandedMarkets ? host.querySelectorAll('input')[3] : null;
    (target || host.querySelector('.market-more')).focus();
  }); host.append(more);
  updatePropButtons();
}
function updatePropButtons() {
  const s = active;
  $('load-props').disabled = !s.selected || !s.markets.length || s.propsLoading || s.loading;
  $('load-props').textContent = s.propsLoading ? 'Loading props…' : 'Load props';
  $('load-props').title = s.sample ? 'Load sample props' : `Up to ${s.markets.length} credits · 1 region`;
  $('load-averages').disabled = !s.rows.length || s.avgsLoading || s.propsLoading || s.loading;
  $('load-averages').textContent = s.avgsLoading ? 'Computing averages…' : 'Compute averages';
  $('load-averages').title = 'Compute last-10 averages · Free';
  $('market-cost').textContent = s.sample ? 'Sample mode uses no API credits' : `${s.markets.length} market${s.markets.length === 1 ? '' : 's'} × 1 region`;
}
function averageNote(saved) {
  if (saved?.expired) return 'Expired · Compute averages again';
  if (!saved || saved.value === '') return 'Manual entry available';
  if (saved.source === 'Manual entry') return storageWarning ? 'Manual · this session only' : 'Manual · saved in this browser';
  if (saved.source === 'Sample average') return 'Illustrative average';
  return `${saved.games} game${saved.games === 1 ? '' : 's'} · through ${dateLabel(saved.latestGame)}${saved.stale ? ' · older data' : ''}${saved.delayed ? ' · refresh delayed' : ''}`;
}
function updateComparison(cell, row, saved) {
  cell.replaceChildren();
  const n = saved?.value !== '' && saved?.value != null ? Number(saved.value) : NaN;
  if (!Number.isFinite(n) || row.point === null || !['Over', 'Under'].includes(row.side)) { cell.textContent = '—'; return; }
  const diff = n - row.point;
  cell.append(el('span', `comparison ${diff > 0 ? 'positive' : diff < 0 ? 'negative' : ''}`, `${diff > 0 ? '+' : ''}${diff.toFixed(1)} vs line`));
  cell.title = diff === 0 ? 'Average at the line' : diff > 0 ? 'Average above line' : 'Average below line';
}
function averageCell(s, row, title) {
  const cell = el('td'), key = avgKey(s, row.market, row.player), saved = getAverage(s, row);
  const value = el('span', 'average-value', saved?.value === '' || saved?.value == null ? '—' : saved.value);
  const edit = el('button', 'average-edit', 'Edit'); edit.type = 'button';
  edit.setAttribute('aria-label', `Edit ${row.player} ${title} average`);
  edit.dataset.averageKey = key;
  const comparison = el('div'); updateComparison(comparison, row, saved);
  const note = el('span', 'cell-note', averageNote(saved));
  cell.append(value, edit, note, comparison);
  edit.addEventListener('click', () => {
    const form = el('form', 'average-editor'), input = el('input', 'avg-input');
    input.type = 'number'; input.min = '0'; input.step = 'any'; input.value = getAverage(s, row)?.value ?? '';
    input.setAttribute('aria-label', `${row.player} ${title} manual average`);
    const help = el('p', 'cell-note', 'Personal average. Save changes only in this browser. Leave blank to clear.');
    const save = el('button', 'average-edit', 'Save'), cancel = el('button', 'average-edit', 'Cancel');
    save.type = 'submit'; cancel.type = 'button';
    const rowIndex = cell.parentElement.sectionRowIndex;
    const restore = () => { renderProps(); $('prop-results').querySelectorAll('[data-average-key]')[rowIndex]?.focus(); };
    cancel.addEventListener('click', restore);
    form.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); restore(); } });
    input.addEventListener('input', () => input.setCustomValidity(''));
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (input.validity.badInput || (input.value !== '' && (!Number.isFinite(Number(input.value)) || Number(input.value) < 0))) {
        input.setCustomValidity('Enter a non-negative average.'); input.reportValidity(); return;
      }
      storage[key] = { value: input.value, source: 'Manual entry' }; saveStorage(); restore();
      if (storageWarning) setStatus('props-status', 'This browser blocked saving. Your averages remain available until this page closes.', true);
    });
    form.append(input, help, save, cancel); cell.replaceChildren(form); input.focus(); input.select();
  });
  return cell;
}
let expiryTimer;
function checkVisibleAverages() {
  clearTimeout(expiryTimer);
  let next = Infinity;
  for (const edit of $('prop-results').querySelectorAll('[data-average-key]')) {
    const entry = storage[edit.dataset.averageKey];
    if (!entry?.expiresAt) continue;
    const current = displayAverage(entry);
    if (!current.expired) { next = Math.min(next, Date.parse(entry.expiresAt)); continue; }
    const cell = edit.parentElement;
    cell.querySelector('.average-value').textContent = '—';
    cell.querySelector('.cell-note').textContent = averageNote(current);
    const comparison = cell.querySelector('.comparison')?.parentElement;
    if (comparison) { comparison.textContent = '—'; comparison.removeAttribute('title'); }
  }
  if (Number.isFinite(next)) expiryTimer = setTimeout(checkVisibleAverages, Math.min(2147483647, Math.max(1, next - Date.now())));
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVisibleAverages(); });

function renderProps() {
  const s = active, host = $('prop-results'); host.replaceChildren();
  $('player-filters').hidden = $('prop-count').hidden = !s.rows.length;
  setStatus('props-status', s.propStatus, s.propError);
  $('prop-side').value = s.side;
  $('player-search').value = s.playerSearch;
  $('prop-sort').value = s.sort; $('prop-page-size').value = String(s.pageSize);
  const available = s.config.markets.filter(([key]) => s.rows.some(row => row.market === key));
  if (!available.some(([key]) => key === s.marketFilter)) s.marketFilter = 'all';
  $('prop-market').replaceChildren(new Option('All markets', 'all'), ...available.map(([key, label]) => new Option(label, key)));
  $('prop-market').value = s.marketFilter;
  // Use the same player names for search and display, including legacy initials.
  const view = browseProps(s.rows.map(row => ({ ...row, player: playerIdentity(row.player).name, originalPlayer: row.player })), {
    search: s.playerSearch, side: s.side, market: s.marketFilter, sort: s.sort, page: s.page, size: s.pageSize,
    marketOrder: s.config.markets.map(([key]) => key),
  });
  s.page = view.page;
  const filteredCount = view.total === s.rows.length ? '' : ` · ${s.rows.length} loaded`;
  $('prop-count').textContent = `${view.first}–${view.last} of ${view.total} ${view.total === 1 ? 'prop' : 'props'} · ${view.players} ${view.players === 1 ? 'player' : 'players'}${filteredCount}`;
  $('prop-pagination').hidden = view.pages <= 1;
  $('prop-prev').disabled = view.page <= 1; $('prop-next').disabled = view.page >= view.pages;
  $('prop-page').replaceChildren(...Array.from({ length: view.pages }, (_, i) => new Option(String(i + 1), String(i + 1))));
  $('prop-page').value = String(view.page); $('prop-pages').textContent = `of ${view.pages}`;
  if (!s.rows.length && !s.propStatus && !s.selected) host.append(el('p', 'status', 'Select a matchup from the scoreboard to explore player props.'));
  if (s.rows.length && !view.total) host.append(el('p', 'status', 'No props match these filters. Reset filters to see all loaded results.'));
  if (view.total) {
    const rows = view.rows.map(row => ({ ...row, player: row.originalPlayer }));
    const section = el('section', 'prop-market');
    const wrapper = el('div', 'table-wrap');
    const table = el('table', 'props-table'), thead = el('thead'), tr = el('tr');
    for (const label of ['PLAYER', 'SIDE', 'LINE', 'BEST PRICE / BOOK', 'LAST-10 AVG']) { const th = el('th', '', label); th.scope = 'col'; tr.append(th); }
    const caption = el('caption', 'sr-only', `${s.config.label} player props. Each row is one player, market, side and exact line. ${s.sample ? 'Illustrative sample data.' : 'Loaded on demand.'}`);
    thead.append(tr); const tbody = el('tbody');
    for (const row of rows) {
      const title = s.config.markets.find(([key]) => key === row.market)?.[1] || row.market;
      const line = el('tr'), best = row.quotes[0];
      const person = playerIdentity(row.player), player = el('td'), identity = el('div', 'player-name'), name = el('div');
      if (person.photo) identity.append(image(person.photo, '', 'player-photo'));
      name.append(el('span', 'name', person.name));
      name.append(el('span', 'player-meta', [s.sample ? person.team : '', person.position, title].filter(Boolean).join(' · ')));
      identity.append(name); player.append(identity);
      line.append(player, el('td', 'side-cell', row.side), el('td', 'prop-line', row.point ?? '—'));
      const offer = el('td'), details = el('details', 'book-details'), summary = el('summary', '', price(best.price)), list = el('ul');
      summary.append(el('span', 'book-name', best.book));
      for (const quote of row.quotes) list.append(el('li', '', `${quote.book}: ${price(quote.price)}${quote.updated ? ` · ${dateTime(quote.updated)}` : ''}`));
      details.append(summary, list); offer.append(details); line.append(offer);
      line.append(averageCell(s, row, title)); tbody.append(line);
    }
    table.append(caption, thead, tbody);
    // Preserve table semantics when small screens reflow rows into a grid.
    table.setAttribute('role', 'table');
    for (const group of [thead, tbody]) {
      group.setAttribute('role', 'rowgroup');
      for (const tr of group.rows) {
        tr.setAttribute('role', 'row');
        for (const cell of tr.cells) cell.setAttribute('role', group === thead ? 'columnheader' : 'cell');
      }
    }
    wrapper.append(table); section.append(wrapper); host.append(section);
  }
  checkVisibleAverages();
  updatePropButtons();
}
async function loadSchedule(withOdds) {
  const s = active, ticket = ++s.request, region = s.region;
  s.loading = true; s.error = false; s.status = withOdds ? 'Loading schedule + lines (3 markets × 1 region)…' : 'Loading the upcoming schedule…';
  renderAll();
  try {
    const result = await api(`/api/${s.config.id}/${withOdds ? `odds?region=${region}` : 'events'}`);
    if (ticket !== s.request) return;
    s.events = result.data; s.sample = false; s.loaded = true; s.updated = result.fetchedAt; resetDetail(s);
    s.selected = [...s.events].sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time))[0]?.id || null;
    s.status = `${s.events.length} matchup${s.events.length === 1 ? '' : 's'} loaded${withOdds ? ' with lines' : ' · schedule only'}. Select a game to explore props.`;
  } catch (error) { if (ticket === s.request) { s.status = `${error.message}${s.events.length ? ' The previous board is still displayed.' : ''}`; s.error = true; } }
  finally { if (ticket === s.request) { s.loading = false; if (active === s) { renderDates(); renderAll(); } } }
}
function loadSample() {
  const s = active; s.request++; s.loading = false; s.sample = true; s.events = sampleEvents(s.config.id); s.loaded = true; s.updated = new Date().toISOString(); resetDetail(s);
  s.selected = 's1'; s.markets = s.config.markets.slice(0, 3).map(([market]) => market);
  s.rows = groupProps(sampleProps(s.config.id, selectedGame(s), s.markets));
  s.error = false; s.status = 'Illustrative prices, rosters, and averages. Load schedule + lines for current data.';
  s.propStatus = 'Sample props · Edit an average to save a personal comparison in this browser.';
  $('team-search').value = ''; renderDates(); renderAll();
}
async function loadProps() {
  const s = active, game = selectedGame(s); if (!game || !s.markets.length) return;
  const ticket = ++s.propRequest, markets = [...s.markets];
  s.propsLoading = true; s.avgsLoading = false; s.propError = false; s.propStatus = 'Loading player props…'; renderMarkets(); renderProps();
  try {
    let data;
    if (s.sample) {
      data = sampleProps(s.config.id, game, markets);
    } else data = (await api(`/api/${s.config.id}/events/${encodeURIComponent(game.id)}/props?region=${s.region}&markets=${markets.join(',')}`)).data;
    if (ticket !== s.propRequest) return;
    s.rows = groupProps(data); s.page = 1;
    s.propStatus = s.rows.length ? (s.sample ? 'Sample props · Illustrative prices and rosters.' : 'Props loaded · Compute averages or add your own with Edit.') : s.sample ? 'No sample prices for this selection. Try the first sample matchup or load a current schedule.' : 'No props returned for these markets. Try other markets or another matchup.';
  } catch (error) { if (ticket === s.propRequest) { s.propStatus = `${error.message}${s.rows.length ? ' Previously loaded props are still displayed.' : ''}`; s.propError = true; } }
  finally { if (ticket === s.propRequest) { s.propsLoading = false; if (active === s) { renderMarkets(); renderProps(); } } }
}
async function loadAverages() {
  const s = active, game = selectedGame(s), ticket = s.propRequest;
  if (!game || !s.rows.length || s.avgsLoading) return;
  if (s.sample) {
    s.propStatus = 'Sample props use historical illustrative rosters. Enter averages manually, or load a live matchup to compute real game-log averages.'; s.propError = false; renderProps(); return;
  }
  s.avgsLoading = true; s.propError = false; s.propStatus = 'Updating averages from game logs. Manual entries will be kept.'; renderProps();
  try {
    const result = await api(`/api/${s.config.id}/averages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      players: [...new Set(s.rows.map(row => row.player))], markets: [...new Set(s.rows.map(row => row.market))], teams: [game.away_team, game.home_team], before: game.commence_time,
    }) });
    if (ticket !== s.propRequest) return;
    let filled = 0, older = false;
    const expiresAt = result.expiresAt || new Date(Date.parse(result.fetchedAt) + 48 * 3600000).toISOString();
    for (const row of s.rows) {
      const key = avgKey(s, row.market, row.player);
      if (getAverage(s, row)?.source !== 'Manual entry') delete storage[key];
    }
    for (const item of result.results) for (const [market, value] of Object.entries(item.values)) {
      const key = avgKey(s, market, item.player);
      if (manualAverage(storage[key])) continue;
      const stale = Date.now() - Date.parse(item.latestGame) > (s.config.id === 'nfl' ? 35 : 21) * 86400000;
      older ||= stale;
      storage[key] = { value: String(value.average), games: value.games, latestGame: item.latestGame,
        source: result.source, expiresAt, delayed: result.delayed, stale }; filled++;
    }
    saveStorage();
    const freshness = result.delayed ? ` Refresh delayed. Using logs fetched ${dateTime(result.fetchedAt)}.` : '';
    s.propStatus = `${filled} ${filled === 1 ? 'average' : 'averages'} updated from ${result.source}. Manual entries kept.${freshness}${result.partial ? ' Some game logs are unavailable.' : ''}${older ? ' Some logs are older. Check the dates shown.' : ''}${storageWarning ? ' Browser storage is unavailable. Changes last for this session only.' : ''}`;
  } catch (error) { if (ticket === s.propRequest) { s.propStatus = `${error.message} You can enter averages manually.`; s.propError = true; } }
  finally { if (ticket === s.propRequest) { s.avgsLoading = false; if (active === s) renderProps(); } }
}

for (const tab of document.querySelectorAll('a[data-league]')) tab.addEventListener('click', event => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const key = tab.dataset.league;
  if (location.pathname !== PAGES[key].path) history.pushState(null, '', PAGES[key].path);
  leagueSwitch(key);
});
window.addEventListener('popstate', () => {
  const key = location.pathname === '/nba/' ? 'nba' : location.pathname === '/nfl/' ? 'nfl' : null;
  if (key) leagueSwitch(key); else location.reload();
});
$('load-events').addEventListener('click', () => loadSchedule(false));
$('load-odds').addEventListener('click', () => loadSchedule(true));
$('sample-mode').addEventListener('click', loadSample);
$('load-props').addEventListener('click', loadProps);
$('load-averages').addEventListener('click', loadAverages);
$('quota').addEventListener('input', renderQuota);
$('team-search').addEventListener('input', renderGames);
$('date-filter').addEventListener('change', renderGames);
$('player-search').addEventListener('input', () => { active.playerSearch = $('player-search').value; active.page = 1; renderProps(); });
$('prop-side').addEventListener('change', () => { active.side = $('prop-side').value; active.page = 1; renderProps(); });
for (const [id, field] of [['prop-market', 'marketFilter'], ['prop-sort', 'sort'], ['prop-page-size', 'pageSize']]) {
  $(id).addEventListener('change', () => { active[field] = field === 'pageSize' ? Number($(id).value) : $(id).value; active.page = 1; renderProps(); });
}
$('prop-reset').addEventListener('click', () => { active.playerSearch = ''; active.side = 'all'; active.marketFilter = 'all'; active.sort = 'market'; active.page = 1; renderProps(); });
function goToPropPage(page) { active.page = page; renderProps(); $('prop-count').focus({ preventScroll: true }); $('prop-count').scrollIntoView({ block: 'start' }); }
$('prop-prev').addEventListener('click', () => goToPropPage(active.page - 1));
$('prop-next').addEventListener('click', () => goToPropPage(active.page + 1));
$('prop-page').addEventListener('change', () => goToPropPage(Number($('prop-page').value)));
$('filters-toggle').addEventListener('click', () => { const open = $('board-filters').hidden; $('board-filters').hidden = !open; $('filters-toggle').setAttribute('aria-expanded', String(open)); if (open) $('team-search').focus(); });
$('region').addEventListener('change', () => {
  active.region = $('region').value; active.request++; active.loading = false;
  if (!active.sample) {
    const id = active.selected;
    resetDetail(active); active.selected = id;
    active.events = active.events.map(({ bookmakers, ...game }) => game);
    active.status = 'Region changed. Reload lines or load props for the selected matchup.'; active.error = false;
  }
  renderAll();
});
// Keep the controls beside the market choices when the two columns stack.
const stacked = matchMedia('(max-width: 980px)');
function placePropActions() {
  const actions = stacked.matches ? $('mobile-prop-actions') : document.querySelector('.control-bar .detail-actions');
  actions.append($('load-props'), $('load-averages'));
}
stacked.addEventListener('change', placePropActions);
placePropActions();
$('edition-date').textContent = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase();
leagueSwitch(active.config.id);
