// Download the published data used for the 1996–2020 history and for backtests from FRED (Federal Reserve Bank
// of St. Louis), and write js/actuals.js. Run by hand when you want newer data:
//   node scripts/fetch-actuals.mjs [--cache dir]
// No API key is needed (public CSV endpoint). The output is committed so the app and CI never need the network.
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const cache = arg('cache', null);
const FROM = '1994-01-01';
const KEEP = '1996-01'; // first month kept (yoy series need the year before)

// name: [FRED id, transform, description]
const MONTHLY = {
  fx: ['EXCAUS', 'level', 'USD/CAD, Canadian dollars per US dollar, monthly average'],
  wti: ['MCOILWTICO', 'level', 'WTI crude oil, US$ per barrel, monthly average'],
  fed: ['FEDFUNDS', 'level', 'Effective federal funds rate, %'],
  boc: ['IRSTCI01CAM156N', 'level', 'Canada overnight interbank rate (tracks the Bank of Canada target), %'],
  us_u: ['UNRATE', 'level', 'US unemployment rate, %'],
  ca_u: ['LRUNTTTTCAM156S', 'level', 'Canada unemployment rate, %'],
  us_cpi: ['CPIAUCSL', 'yoy', 'US CPI, all items, % change from a year earlier'],
  ca_cpi: ['CANCPIALLMINMEI', 'yoy', 'Canada CPI, all items, % change from a year earlier (OECD series; ends early 2025)'],
  us_y10: ['GS10', 'level', 'US 10-year Treasury yield, %'],
  ca_y10: ['IRLTLT01CAM156N', 'level', 'Canada 10-year government bond yield, %'],
  us_mort: ['MORTGAGE30US', 'level', 'US 30-year fixed mortgage rate, %, monthly average of weekly data'],
  us_hpi: ['CSUSHPINSA', 'yoy', 'Case-Shiller US national home price index, % change from a year earlier'],
  us_saving: ['PSAVERT', 'level', 'US personal saving rate, %'],
  us_pop: ['POPTHM', 'level', 'US population, thousands'],
  copper: ['PCOPPUSDM', 'level', 'Copper, US$ per tonne (IMF)'],
  food: ['PFOODINDEXM', 'level', 'IMF food price index'],
  usd: ['DTWEXAFEGS', 'level', 'US dollar against other advanced-economy currencies (Fed index, Jan 2006 = 100; Canada is about 30% of it). Before 2006: the Fed major-currencies index (TWEXMMTH, Canada also ~30%), rescaled to join it in Jan 2006'],
  vix: ['VIXCLS', 'level', 'VIX stock-market volatility index'],
  spx: ['SP500', 'first', 'S&P 500, first trading day of the month (FRED keeps 10 years)'],
};
const QUARTERLY = {
  us_gdp: ['GDPC1', 'saar', 'US real GDP, % change from the previous quarter at an annual rate'],
  ca_gdp: ['NGDPRSAXDCCAQ', 'saar', 'Canada real GDP, % change from the previous quarter at an annual rate'],
  ca_hpi: ['QCAN628BIS', 'yoy', 'Canada residential property prices (BIS), % change from a year earlier'],
};

async function get(id) {
  const file = cache && path.join(cache, id + '.csv');
  if (file && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${FROM}`);
  if (!r.ok) throw new Error(`${id}: HTTP ${r.status}`);
  const t = await r.text();
  if (file) fs.writeFileSync(file, t);
  return t;
}
function parse(csv) {
  return csv.trim().split('\n').slice(1).map((l) => l.split(',')).filter(([, v]) => v !== '' && v !== '.' && Number.isFinite(+v)).map(([d, v]) => [d.slice(0, 7), d, +v]);
}
const r = (v, d) => +v.toFixed(d);

const out = { source: 'FRED, Federal Reserve Bank of St. Louis (https://fred.stlouisfed.org)', fetched: new Date().toISOString().slice(0, 10), monthly: {}, quarterly: {} };
for (const [name, [id, how, about]] of Object.entries(MONTHLY)) {
  const rows = parse(await get(id));
  const byMonth = new Map();
  for (const [ym, , v] of rows) { if (!byMonth.has(ym)) byMonth.set(ym, []); byMonth.get(ym).push(v); }
  let pts = [...byMonth.entries()].map(([ym, vs]) => [ym, how === 'first' ? vs[0] : vs.reduce((a, b) => a + b, 0) / vs.length]);
  if (name === 'usd') { // splice the older major-currencies index in front, rescaled at the join month
    const old = new Map(parse(await get('TWEXMMTH')).map(([ym, , v]) => [ym, v]));
    const k = old.get(pts[0][0]) ? pts[0][1] / old.get(pts[0][0]) : 1;
    pts = [...old.entries()].filter(([ym]) => ym < pts[0][0]).map(([ym, v]) => [ym, v * k]).concat(pts);
  }
  if (how === 'yoy') { const m = new Map(pts); pts = pts.map(([ym, v]) => { const y = `${+ym.slice(0, 4) - 1}${ym.slice(4)}`; return m.has(y) ? [ym, (v / m.get(y) - 1) * 100] : null; }).filter(Boolean); }
  pts = pts.filter(([ym]) => ym >= KEEP);
  // make the series contiguous; months missing at the source (e.g. US data not published during the Oct 2025
  // government shutdown) are filled by linear interpolation and listed in `filled`
  const idx = (ym) => { const [y, m] = ym.split('-').map(Number); return y * 12 + m - 1; };
  const ymOf = (k) => `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`;
  const have = new Map(pts.map(([ym, v]) => [idx(ym), v]));
  const k0 = idx(pts[0][0]), k1 = idx(pts[pts.length - 1][0]);
  const values = [], filled = [];
  for (let k = k0; k <= k1; k++) {
    if (have.has(k)) { values.push(have.get(k)); continue; }
    let a = k - 1, b = k + 1; while (!have.has(b)) b++;
    values.push(have.get(a) + (have.get(b) - have.get(a)) * (k - a) / (b - a)); have.set(k, values[values.length - 1]);
    filled.push(ymOf(k));
  }
  out.monthly[name] = { id, about, start: pts[0][0], values: values.map((v) => r(v, name === 'fx' ? 4 : name === 'usd' ? 3 : 2)), ...(filled.length ? { filled } : {}) };
  if (filled.length) console.log('  filled by interpolation:', filled.join(', '));
  console.log(name.padEnd(10), id.padEnd(18), pts[0][0], '→', pts[pts.length - 1][0]);
}
for (const [name, [id, how, about]] of Object.entries(QUARTERLY)) {
  const rows = parse(await get(id));
  let pts = rows.map(([ym, , v]) => [ym, v]);
  if (how === 'saar') pts = pts.slice(1).map(([ym, v], i) => [ym, ((v / pts[i][1]) ** 4 - 1) * 100]);
  if (how === 'yoy') pts = pts.slice(4).map(([ym, v], i) => [ym, (v / pts[i][1] - 1) * 100]);
  pts = pts.filter(([ym]) => ym >= KEEP);
  out.quarterly[name] = { id, about, start: pts[0][0], values: pts.map(([, v]) => r(v, 2)) };
  console.log(name.padEnd(10), id.padEnd(18), pts[0][0], '→', pts[pts.length - 1][0]);
}

const js = `/* Published data from FRED, generated by scripts/fetch-actuals.mjs on ${out.fetched}. Do not edit by hand.
 * Used for the 1996–2020 history (js/data.js) and to compare model runs with what actually happened.
 * monthly.<name>.values[i] is month i counted from monthly.<name>.start; quarterly values are per quarter. */
(function (global) {
  const A = ${JSON.stringify(out, null, 0).replace(/\],"/g, '],\n  "').replace(/\},"/g, '},\n  "')};
  // value of a monthly series at "YYYY-MM" (undefined outside the data)
  A.at = (name, ym) => { const s = A.monthly[name]; if (!s) return undefined; const [y, m] = ym.split('-').map(Number), [y0, m0] = s.start.split('-').map(Number); return s.values[(y - y0) * 12 + (m - m0)]; };
  global.ECO_ACTUALS = A;
  if (typeof module !== 'undefined') module.exports = A;
})(typeof window !== 'undefined' ? window : globalThis);
`;
fs.writeFileSync(new URL('../js/actuals.js', import.meta.url), js);
console.log('wrote js/actuals.js', (js.length / 1024).toFixed(1), 'KB');
