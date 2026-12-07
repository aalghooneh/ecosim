// Backtest: start the simulator in the past, let the model take over, and compare what it produces with what
// actually happened (js/actuals.js, from FRED). Three ten-year study cases (1996–2006, 2006–2016, 2016–2026)
// and fourteen five-year runs starting every other January 1997–2023, each run
//   - blind: the model invents everything after the takeover (oil, the world dollar, policy, shocks), and
//   - events-aware: the model is told the things no macro model can forecast (world prices, the world dollar,
//     fiscal and trade policy, population, and the critical events) and works out the rest itself.
// Writes docs/BACKTEST.md and docs/backtest/*.svg.
//   node eval/backtest.mjs [--seeds 200]
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../js/engine.js');
const ACT = require('../js/actuals.js');
const D = E.D;

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SEEDS = +arg('seeds', 200);
const OUT = new URL('../docs/', import.meta.url);
fs.mkdirSync(new URL('backtest/', OUT), { recursive: true });
for (const f of fs.readdirSync(new URL('backtest/', OUT))) fs.unlinkSync(new URL(`backtest/${f}`, OUT));

// ---------------------------------------------------------------- helpers
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const actual = (name, y, m) => ACT.at(name, ym(y, m));
const lastOf = (s) => { const n = s.values.length - 1; const [y, m] = s.start.split('-').map(Number); return [y + Math.floor((m - 1 + n) / 12), (m - 1 + n) % 12 + 1]; };
const LAST = lastOf(ACT.monthly.fx);
const quantile = (xs, q) => { const a = xs.filter(Number.isFinite).sort((p, r) => p - r); if (!a.length) return NaN; const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const f = (v, d = 2) => (v === undefined || v === null || Number.isNaN(v) ? '–' : Number(v).toFixed(d));
const pct = (v) => `${Math.round(v)}%`;

const SERIES = {
  fx: (s, m) => s.G.hist.fx[m], wti: (s, m) => s.G.hist.wti[m],
  fed: (s, m) => s.T.US.hist.policy[m], boc: (s, m) => s.T.CA.hist.policy[m],
  us_u: (s, m) => s.T.US.hist.u[m], ca_u: (s, m) => s.T.CA.hist.u[m],
  us_cpi: (s, m) => s.T.US.hist.infl[m], ca_cpi: (s, m) => s.T.CA.hist.infl[m],
  us_y10: (s, m) => s.T.US.hist.y10[m], ca_y10: (s, m) => s.T.CA.hist.y10[m],
};
const NAMES = { fx: 'USD/CAD', fed: 'Fed rate (%)', boc: 'BoC rate (%)', us_u: 'US unemployment (%)', ca_u: 'Canada unemployment (%)', us_cpi: 'US inflation (%)', ca_cpi: 'Canada inflation (%)', us_y10: 'US 10-year yield (%)', ca_y10: 'Canada 10-year yield (%)', wti: 'WTI oil (US$ per barrel)' };
const DEC = (n) => (n === 'fx' ? 3 : n === 'wti' ? 1 : 2);

// run many seeds for one period; returns [{series: [month]}]
function ensemble({ start, takeover, end, known }, seeds) {
  E.setPeriod({ start, takeover, end, known });
  const runs = [];
  for (let k = 0; k < seeds; k++) {
    const s = new E.Sim(1000 + k); while (!s.done) s.stepMonth();
    const out = {}; for (const [n, g] of Object.entries(SERIES)) out[n] = s.G.hist.fx.map((_, m) => g(s, m));
    runs.push(out);
  }
  E.setPeriod();
  return runs;
}
const band = (runs, name, m) => { const xs = runs.map((r) => r[name][m]); return { p10: quantile(xs, 0.1), p50: quantile(xs, 0.5), p90: quantile(xs, 0.9) }; };

// ---------------------------------------------------------------- tiny SVG line chart
function svgChart({ title, x0, x1, lines, bands = [], unit = '', yfmt = (v) => v.toFixed(2), markers = [] }) {
  const W = 760, H = 320, L = 52, R = 14, T = 30, B = 48;
  const all = [...lines.flatMap((l) => l.pts.map((p) => p[1])), ...bands.flatMap((b) => [...b.lo.map((p) => p[1]), ...b.hi.map((p) => p[1])])].filter(Number.isFinite);
  let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const X = (t) => L + (t - x0) / (x1 - x0) * (W - L - R), Y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
  const path = (pts) => pts.filter((p) => Number.isFinite(p[1])).map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Helvetica,Arial,sans-serif" font-size="11">`;
  s += `<rect width="${W}" height="${H}" fill="#fff"/><text x="${L}" y="18" font-size="13" font-weight="bold" fill="#222">${title}</text>`;
  for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4; s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eee"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" fill="#666">${yfmt(v)}${unit}</text>`; }
  for (let y = Math.ceil(x0); y <= x1; y++) s += `<line x1="${X(y)}" x2="${X(y)}" y1="${T}" y2="${H - B}" stroke="#f3f3f3"/><text x="${X(y)}" y="${H - B + 16}" text-anchor="middle" fill="#666">${y}</text>`;
  for (const mk of markers) s += `<line x1="${X(mk.t)}" x2="${X(mk.t)}" y1="${T}" y2="${H - B}" stroke="#999" stroke-dasharray="4 3"/><text x="${X(mk.t) + 4}" y="${T + 12}" fill="#777">${mk.label}</text>`;
  for (const b of bands) s += `<path d="${path(b.lo)}${b.hi.slice().reverse().map((p) => `L${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('')}Z" fill="${b.color}" opacity="0.15"/>`;
  for (const l of lines) s += `<path d="${path(l.pts)}" fill="none" stroke="${l.color}" stroke-width="${l.width || 2}"${l.dash ? ' stroke-dasharray="6 4"' : ''}/>`;
  let lx = L + 8; const ly = H - 8;
  for (const l of lines) { s += `<line x1="${lx}" x2="${lx + 18}" y1="${ly - 4}" y2="${ly - 4}" stroke="${l.color}" stroke-width="2"${l.dash ? ' stroke-dasharray="6 4"' : ''}/><text x="${lx + 22}" y="${ly}" fill="#333">${l.name}</text>`; lx += 30 + l.name.length * 6; }
  for (const b of bands) { s += `<rect x="${lx}" y="${ly - 9}" width="18" height="9" fill="${b.color}" opacity="0.3"/><text x="${lx + 22}" y="${ly}" fill="#333">${b.name}</text>`; lx += 30 + b.name.length * 6; }
  return s + '</svg>';
}
const save = (name, svg) => fs.writeFileSync(new URL(`backtest/${name}.svg`, OUT), svg);
const BLIND = '#d9480f', KNOWN = '#2b8a3e', ACTUAL = '#222', RW = '#1c7ed6';

// ================================================================ the two study cases
const CASES = [
  { key: 'c', start: 1996, takeover: 1997, end: 2006, title: '1996–2006: the Asian and Russian crises, the dot-com boom and bust, 9/11', oos: true },
  { key: 'a', start: 2006, takeover: 2007, end: 2016, title: '2006–2016: the financial crisis and the oil boom and bust' },
  { key: 'b', start: 2016, takeover: 2017, end: 2027, title: '2016–2026: COVID, the inflation surge and the tariffs' },
];
for (const C of CASES) {
  C.ymOf = (m) => [C.start + Math.floor(m / 12), m % 12 + 1];
  C.tOf = (m) => C.start + m / 12;
  const lastM = Math.min((C.end - C.start) * 12, (LAST[0] - C.start) * 12 + LAST[1]);
  C.all = Array.from({ length: lastM }, (_, m) => m);
  C.proj = C.all.filter((m) => m >= (C.takeover - C.start) * 12);
  C.blind = ensemble({ ...C, known: false }, SEEDS);
  C.known = ensemble({ ...C, known: true }, SEEDS);
  C.score = {};
  for (const n of Object.keys(NAMES)) {
    const rw = actual(n, C.takeover - 1, 12);
    const rows = C.proj.map((m) => { const a = actual(n, ...C.ymOf(m)); return a === undefined ? null : { m, a, b: band(C.blind, n, m), k: band(C.known, n, m) }; }).filter(Boolean);
    C.score[n] = {
      rw, n: rows.length,
      blind: mean(rows.map((r) => Math.abs(r.b.p50 - r.a))), known: mean(rows.map((r) => Math.abs(r.k.p50 - r.a))), noChange: mean(rows.map((r) => Math.abs(rw - r.a))),
      coverBlind: mean(rows.map((r) => (r.a >= r.b.p10 && r.a <= r.b.p90 ? 1 : 0))) * 100, coverKnown: mean(rows.map((r) => (r.a >= r.k.p10 && r.a <= r.k.p90 ? 1 : 0))) * 100,
    };
  }
  // charts
  const x0 = C.start, x1 = C.tOf(C.all.length - 1) + 1 / 12, markers = [{ t: C.takeover, label: 'model takes over' }];
  const actualLine = (n, name = 'actual', color = ACTUAL, dash = false) => ({ name, color, dash, width: dash ? 1.5 : 2.2, pts: C.all.map((m) => [C.tOf(m), actual(n, ...C.ymOf(m))]) });
  const med = (runs, n) => C.all.map((m) => [C.tOf(m), m < C.proj[0] ? runs[0][n][m] : band(runs, n, m).p50]);
  const bandOf = (runs, n, name, color) => ({ name, color, lo: C.proj.map((m) => [C.tOf(m), band(runs, n, m).p10]), hi: C.proj.map((m) => [C.tOf(m), band(runs, n, m).p90]) });
  save(`${C.key}-fx`, svgChart({
    title: `USD/CAD, ${C.start}–${C.end}: model from Jan ${C.takeover} vs actual`, x0, x1, markers, yfmt: (v) => v.toFixed(2),
    bands: [bandOf(C.known, 'fx', 'events-aware 10–90%', KNOWN)],
    lines: [actualLine('fx'), { name: 'blind model', color: BLIND, width: 1.6, pts: med(C.blind, 'fx') }, { name: 'events-aware model', color: KNOWN, pts: med(C.known, 'fx') },
      { name: 'no change', color: RW, dash: true, width: 1.3, pts: C.proj.map((m) => [C.tOf(m), C.score.fx.rw]) }],
  }));
  const pair = (file, title, a, b, la, lb, fmt = (v) => v.toFixed(1)) => save(`${C.key}-${file}`, svgChart({
    title, x0, x1, markers, yfmt: fmt,
    lines: [actualLine(a, `${la} actual`, ACTUAL), { name: `${la} model`, color: KNOWN, pts: med(C.known, a) },
      actualLine(b, `${lb} actual`, '#868e96', true), { name: `${lb} model`, color: '#e8590c', dash: true, pts: med(C.known, b) }],
  }));
  pair('rates', `Policy rates, %: events-aware model from Jan ${C.takeover} vs actual`, 'fed', 'boc', 'Fed', 'BoC');
  pair('unemp', `Unemployment, %: events-aware model from Jan ${C.takeover} vs actual`, 'us_u', 'ca_u', 'US', 'Canada');
  pair('infl', `Inflation, %: events-aware model from Jan ${C.takeover} vs actual`, 'us_cpi', 'ca_cpi', 'US', 'Canada');
  // annual table
  C.annual = [];
  for (let y = C.takeover; y < C.end; y++) {
    const ms = C.proj.filter((m) => C.ymOf(m)[0] === y);
    if (!ms.length) continue;
    const avgA = (n) => { const v = ms.map((m) => actual(n, ...C.ymOf(m))).filter((x) => x !== undefined); return v.length === ms.length ? mean(v) : undefined; };
    const avgM = (runs, n) => quantile(runs.map((r) => mean(ms.map((m) => r[n][m]))), 0.5);
    C.annual.push({ y, partial: ms.length < 12, row: ['fx', 'fed', 'boc', 'us_cpi', 'ca_cpi', 'us_u', 'ca_u'].map((n) => [avgM(C.blind, n), avgM(C.known, n), avgA(n)]) });
  }
}

// ================================================================ rolling one-year tests (takeover every January)
const roll = { blind: [], known: [] };
for (let o = 1997; o <= LAST[0]; o++) {
  const start = Math.max(1996, Math.min(o - 1, 2021)), end = Math.min(2031, o + 1);
  const rw = actual('fx', o - 1, 12);
  for (const mode of ['blind', 'known']) {
    const runs = ensemble({ start, takeover: o, end, known: mode === 'known' }, Math.max(4, Math.round(SEEDS / 4)));
    const om = (o - start) * 12;
    for (let h = 0; h < 12; h++) {
      const a = actual('fx', o, h + 1); if (a === undefined) continue;
      const p = band(runs, 'fx', om + h).p50;
      roll[mode].push({ o, h, err: Math.abs(p - a), rw: Math.abs(rw - a), end12: h === 11 ? { p, a, rw } : null });
    }
  }
}
const rollStats = (mode, from, to) => {
  const r = roll[mode].filter((x) => x.o >= from && x.o <= to);
  const ends = r.filter((x) => x.end12).map((x) => x.end12);
  return { mae: mean(r.map((x) => x.err)), rw: mean(r.map((x) => x.rw)), dir: mean(ends.map((e) => (Math.sign(e.p - e.rw) === Math.sign(e.a - e.rw) ? 1 : 0))) * 100, n: ends.length };
};
const R = { c: { blind: rollStats('blind', 1997, 2005), known: rollStats('known', 1997, 2005) }, a: { blind: rollStats('blind', 2007, 2015), known: rollStats('known', 2007, 2015) }, b: { blind: rollStats('blind', 2016, 2025), known: rollStats('known', 2016, 2025) } };

// ================================================================ many start dates: the model takes over every other January
// 1997–2023 and runs five years (to the data end for the last ones). Same scoring as the study cases.
const HLWR = JSON.parse(fs.readFileSync(new URL('hlw-rstar.json', import.meta.url)));
const MSTARTS = [1997, 1999, 2001, 2003, 2005, 2007, 2009, 2011, 2013, 2015, 2017, 2019, 2021, 2023].filter((y) => y <= LAST[0]);
const MVARS = ['fx', 'fed', 'boc', 'us_y10', 'ca_y10', 'us_u', 'ca_u', 'us_cpi', 'ca_cpi'];
const MSEEDS = Math.max(8, Math.round(SEEDS / 10));
function multi(known, rstar) {
  const out = {};
  for (const tk of MSTARTS) {
    const start = Math.min(2021, tk - 1), end = Math.min(2031, tk + 5);
    const keep = { US: D.towns.US.rN, CA: D.towns.CA.rN };
    if (rstar) for (const c of ['US', 'CA']) D.towns[c].rN = HLWR[c][`${tk - 1}Q3`]; // the estimate available at the start
    const runs = ensemble({ start, takeover: tk, end, known }, MSEEDS);
    for (const c of ['US', 'CA']) D.towns[c].rN = keep[c];
    out[tk] = {};
    for (const n of MVARS) {
      const rw = actual(n, tk - 1, 12); let e = 0, r = 0, k = 0;
      for (let m = (tk - start) * 12; m < (end - start) * 12; m++) {
        const a = actual(n, start + Math.floor(m / 12), m % 12 + 1); if (a === undefined) continue;
        e += Math.abs(band(runs, n, m).p50 - a); r += Math.abs(rw - a); k++;
      }
      out[tk][n] = { mae: e / k, rw: r / k };
    }
  }
  return out;
}
const M = { known: multi(true), blind: multi(false), hlw: multi(true, true) };
const MPER = [['Starts 1997–2005', (t) => t < 2006], ['Starts 2007–2015', (t) => t >= 2006 && t < 2016], ['Starts 2017–2023', (t) => t >= 2016], ['All 14 starts', () => true]];
const mAvg = (set, n, sel, fld = 'mae') => mean(MSTARTS.filter(sel).map((t) => set[t][n][fld]));

// ================================================================ the USD/CAD equation on its own, given the actual drivers
// The engine's equation (js/engine.js, globalStep), in logs, from 3-month averages before the start (subscript 0):
//   fair_t = fx0 + bu (usd_t - usd0) + bo (wti_t - wti0) + br ((Fed_t - BoC_t) - gap0)   [+ a small tariff term]
//   fx_t   = fx_t-1 + k (fair_t - fx_t-1)
// usd is the Fed's advanced-economy dollar index with Canada's ~30% weight taken out.
const months = []; for (let y = 1996; y <= LAST[0]; y++) for (let m = 1; m <= 12; m++) { const k = ym(y, m); if (['fx', 'wti', 'fed', 'boc', 'usd'].every((n) => ACT.at(n, k) !== undefined)) months.push(k); }
const ROW = months.map((k) => { const fx = ACT.at('fx', k); return { k, fx, lfx: Math.log(fx), lusd: (Math.log(ACT.at('usd', k)) - 0.3 * Math.log(fx)) / 0.7, lw: Math.log(ACT.at('wti', k)), gap: ACT.at('fed', k) - ACT.at('boc', k) }; });
const iOf = (k) => ROW.findIndex((r) => r.k === k);
const tI = (i) => +ROW[i].k.slice(0, 4) + (+ROW[i].k.slice(5) - 1) / 12;
function eqPath(i0, n, p) {
  const av = (g) => (g(ROW[i0 - 1]) + g(ROW[i0 - 2]) + g(ROW[i0 - 3])) / 3;
  const a = { lfx: av((r) => r.lfx), lusd: av((r) => r.lusd), lw: av((r) => r.lw), gap: av((r) => r.gap) };
  let lfx = ROW[i0 - 1].lfx; const out = [];
  for (let i = i0; i < Math.min(ROW.length, i0 + n); i++) {
    const r = ROW[i], fair = a.lfx + p.bu * (r.lusd - a.lusd) + p.bo * (r.lw - a.lw) + p.br * (r.gap - a.gap);
    lfx += p.k * (fair - lfx); out.push([i, Math.exp(lfx)]);
  }
  return out;
}
const eqScore = (p, years, h) => { const e = []; for (const y of years) { const i0 = iOf(ym(y, 1)); if (i0 < 3) continue; for (const [i, v] of eqPath(i0, h, p)) e.push(Math.abs(v - ROW[i].fx)); } return mean(e); };
const rwScore = (years, h) => { const e = []; for (const y of years) { const i0 = iOf(ym(y, 1)); if (i0 < 3) continue; for (let i = i0; i < Math.min(ROW.length, i0 + h); i++) e.push(Math.abs(ROW[i].fx - ROW[i0 - 1].fx)); } return mean(e); };
const YC = [1997, 1998, 1999, 2000, 2001, 2002, 2003, 2004, 2005], YA = [2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015], YB = [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].filter((y) => y <= LAST[0]);
const GRID = []; for (const bu of [0, 0.3, 0.5, 0.7, 0.9]) for (const bo of [0, -0.05, -0.1, -0.15, -0.2]) for (const br of [0, 0.02, 0.04, 0.06]) for (const k of [0.2, 0.4, 0.6, 1]) GRID.push({ bu, bo, br, k });
const ENGINE = { bu: 0.7, bo: -0.1, br: 0, k: 0.6 };
const OLD = { bu: 0, bo: -0.004 * 60, br: 0.04 / 1.33, k: 0.07 }; // the previous rule, written in logs at WTI ≈ $60, USD/CAD ≈ 1.33
const OILONLY = { bu: 0, bo: -0.2, br: 0, k: 0.6 };
const eq = {};
for (const h of [12, 120]) {
  const sc = GRID.map((p) => ({ p, a: eqScore(p, YA, h), b: eqScore(p, YB, h), c: eqScore(p, YC, h) }));
  const fitA = sc.reduce((x, y) => (y.a < x.a ? y : x)), fitB = sc.reduce((x, y) => (y.b < x.b ? y : x)), fitC = sc.reduce((x, y) => (y.c < x.c ? y : x));
  eq[h] = { rwA: rwScore(YA, h), rwB: rwScore(YB, h), rwC: rwScore(YC, h), fitA, fitB, fitC,
    engine: { a: eqScore(ENGINE, YA, h), b: eqScore(ENGINE, YB, h), c: eqScore(ENGINE, YC, h) }, old: { a: eqScore(OLD, YA, h), b: eqScore(OLD, YB, h), c: eqScore(OLD, YC, h) }, oil: { a: eqScore(OILONLY, YA, h), b: eqScore(OILONLY, YB, h), c: eqScore(OILONLY, YC, h) } };
}
// long paths of the equation from Jan 2007 and Jan 2017 with the actual drivers
for (const [key, y0, y1] of [['c', 1997, 2006], ['a', 2007, 2016], ['b', 2017, 2027]]) {
  const i0 = iOf(ym(y0, 1)), iEnd = Math.min(ROW.length, iOf(ym(Math.min(y1, LAST[0]), 1)) < 0 ? ROW.length : (y1 > LAST[0] ? ROW.length : iOf(ym(y1, 1))));
  const n = iEnd - i0;
  const p = eqPath(i0, n, ENGINE), po = eqPath(i0, n, OLD);
  save(`${key}-fx-equation`, svgChart({
    title: `USD/CAD equation fed with the actual dollar and oil, from Jan ${y0}`, x0: y0 - 1, x1: tI(iEnd - 1) + 1 / 12, yfmt: (v) => v.toFixed(2),
    markers: [{ t: y0, label: 'start' }],
    lines: [{ name: 'actual', color: ACTUAL, pts: ROW.slice(i0 - 12, iEnd).map((r, j) => [tI(i0 - 12 + j), r.fx]) }, { name: 'engine equation', color: KNOWN, pts: p.map(([i, v]) => [tI(i), v]) },
      { name: 'old equation (oil + rates)', color: BLIND, width: 1.6, pts: po.map(([i, v]) => [tI(i), v]) }, { name: 'no change', color: RW, dash: true, width: 1.3, pts: p.map(([i]) => [tI(i), ROW[i0 - 1].fx]) }],
  }));
}

// ================================================================ structural averages by decade (actual data)
const avgAct = (n, a, b) => { const v = []; for (let y = a; y <= b; y++) for (let m = 1; m <= 12; m++) { const x = actual(n, y, m); if (x !== undefined) v.push(x); } return mean(v); };
const structOf = (a, b) => ({ realUS: avgAct('fed', a, b) - avgAct('us_cpi', a, b), realCA: avgAct('boc', a, b) - avgAct('ca_cpi', a, b), uUS: avgAct('us_u', a, b), uCA: avgAct('ca_u', a, b), y10US: avgAct('us_y10', a, b), y10CA: avgAct('ca_y10', a, b) });
const STRUCT = { c: structOf(1997, 2005), a: structOf(2007, 2015), b: structOf(2017, 2025) };

// ================================================================ write the report
const Cc = CASES[0], A = CASES[1], B = CASES[2];
const fxLine = (C) => `${f(C.score.fx.known, 3)} events-aware, ${f(C.score.fx.blind, 3)} blind, ${f(C.score.fx.noChange, 3)} no change`;
const VARS = Object.keys(NAMES).filter((n) => n !== 'wti');
const wins = (C, mode) => VARS.filter((n) => C.score[n][mode] < C.score[n].noChange);
const caseTable = (C) => {
  const rows = VARS.map((n) => { const s = C.score[n]; return `| ${NAMES[n]} | ${f(s.known, DEC(n))} | ${f(s.blind, DEC(n))} | ${f(s.noChange, DEC(n))} | ${pct(s.coverKnown)} |`; });
  const w = C.score.wti;
  rows.push(`| ${NAMES.wti} | given (actual) | ${f(w.blind, 1)} | ${f(w.noChange, 1)} | – |`);
  return `Average error over the projected months (model median minus actual, in the variable's units):\n\n| Variable | Events-aware | Blind | No change | Actual inside events-aware 10–90% band |\n|---|---|---|---|---|\n${rows.join('\n')}`;
};
const annualTable = (C) => `| Year | USD/CAD blind | events-aware | actual | Fed model | actual | BoC model | actual | US CPI model | actual | CA CPI model | actual | US unemp. model | actual | CA unemp. model | actual |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${C.annual.map(({ y, partial, row }) => `| ${y}${partial ? '*' : ''} | ${f(row[0][0], 3)} | ${f(row[0][1], 3)} | ${f(row[0][2], 3)} | ${row.slice(1).map(([, k, a]) => `${f(k, 1)} | ${f(a, 1)}`).join(' | ')} |`).join('\n')}`;
const caCpiEnd = ym(...lastOf(ACT.monthly.ca_cpi));
const fxVerdict = (() => {
  const a = A.score.fx.known < A.score.fx.noChange, b = B.score.fx.known < B.score.fx.noChange;
  if (a && b) return 'The events-aware model beats no change in both decades.';
  if (a) return 'The events-aware model beats no change in the first decade, when the loonie moved a lot. In the second it does not: USD/CAD ended close to where it started, so "no change" is a tough benchmark, and most of the model\'s error comes from years when its own interest rates were off (see the year-by-year table).';
  if (b) return 'The events-aware model beats no change in the second decade but not the first.';
  return 'The events-aware model does not beat no change in either decade.';
})();

const md = `# Backtest: can EcoSim get the economy, and USD/CAD, right?

_Generated by \`node eval/backtest.mjs\` on ${new Date().toISOString().slice(0, 10)} (${SEEDS} random seeds per run; actual data from FRED up to ${ym(...LAST)}, see \`js/actuals.js\`). Rerun it after changing the model._

**Question.** EcoSim replays real history up to a "takeover" date and then runs on its own equations. If we start it in the past, how close does it get to what really happened, in particular to the USD/CAD exchange rate? Three ten-year study cases are used:

- **${A.title}** (start Jan ${A.start}, model from Jan ${A.takeover})
- **${B.title}** (start Jan ${B.start}, model from Jan ${B.takeover})
- **${Cc.title}** (start Jan ${Cc.start}, model from Jan ${Cc.takeover}). This decade was added after the first round of changes, which were chosen on the two later decades; the December 2026 round was judged on all three (see "How the test works").

Each case is run two ways:

- **Blind:** after the takeover the model invents everything: oil prices, the US dollar's moves against other currencies, policy, and random shocks. This is what the app does in a normal run.
- **Events-aware:** the model is told what no economic model can forecast: what happened to world oil, metal and food prices, the US dollar against other major currencies, government spending, tariffs, trade shares and population, plus the critical events below. It has to work out inflation, unemployment, interest rates, bond yields, the exchange rate, house prices and the rest with its own equations. This tests whether **the economic math behaves right**.

Critical events given to the model (\`DATA.critical\` in \`js/data.js\`):

${D.critical.map((e) => `- **${e.name}.**${e.from ? ` Output hit in ${e.from[0]} Q${e.from[1]}–${e.to[0]} Q${e.to[1]}, sized from published real GDP in those quarters (growth minus normal growth).` : ''}${e.drag ? ` Afterwards a slow-recovery drag (US ${e.drag.US} pp a year, Canada ${e.drag.CA} pp, fading over ${e.dragYears} years), as after banking crises in general.` : ''}${e.infl ? ` Extra inflation peaking at ${Math.max(...e.infl.US.map((k) => k[1]))} pp in the US and ${Math.max(...e.infl.CA.map((k) => k[1]))} pp in Canada (mid-2022), roughly what published decompositions attribute to shortages.` : ''}`).join('\n')}

## Short answer

- **When the model knows the events, its economics is mostly right.** Over the projected years the events-aware model beats the no-change forecast on ${wins(A, 'known').length} of ${VARS.length} variables in 2007–2015 and ${wins(B, 'known').length} of ${VARS.length} in 2017–2026. Interest rates, unemployment and inflation follow the actual paths through the financial crisis, the zero-rate years, COVID and the 2022 inflation surge (charts below).
- **USD/CAD, average error over the projected years:** 2007–2015: ${fxLine(A)}. 2017–2026: ${fxLine(B)}. ${fxVerdict}
- **The exchange-rate equation itself works when its inputs are right.** Fed the actual US dollar index and oil price, the equation's ten-year error is ${f(eq[120].engine.a, 3)} (from 2007) and ${f(eq[120].engine.b, 3)} (from 2016), against ${f(eq[120].rwA, 3)} and ${f(eq[120].rwB, 3)} for no change and ${f(eq[120].old.a, 3)} and ${f(eq[120].old.b, 3)} for the oil-and-rates equation used before 2026. The biggest missing piece was the US dollar's moves against all other currencies, which carry about 70% into USD/CAD.
- **Without knowing the events, USD/CAD cannot be forecast**, by EcoSim or, as decades of research show, by anyone's model. Blind error: ${f(A.score.fx.blind, 3)} and ${f(B.score.fx.blind, 3)}, against ${f(A.score.fx.noChange, 3)} and ${f(B.score.fx.noChange, 3)} for no change. One year ahead, with the takeover rolled every January, the blind model's error is ${f(R.a.blind.mae, 3)} / ${f(R.b.blind.mae, 3)} against ${f(R.a.blind.rw, 3)} / ${f(R.b.blind.rw, 3)} for no change (2007–2015 / 2016–2025): the classic Meese–Rogoff result. With the events known it is ${f(R.a.known.mae, 3)} / ${f(R.b.known.mae, 3)}.

- **Fourteen start dates, 1997 to 2023, five years each** (section "Many start dates"): with the events known, USD/CAD error averages ${f(mAvg(M.known, 'fx', () => true), 3)} against ${f(mAvg(M.known, 'fx', () => true, 'rw'), 3)} for no change, and the model beats no change on ${MVARS.filter((n) => mAvg(M.known, n, () => true) < mAvg(M.known, n, () => true, 'rw')).length} of ${MVARS.length} variables. Blind, USD/CAD error is ${f(mAvg(M.blind, 'fx', () => true), 3)}: as good as no change, and no better.
- **1997–2006, the decade added last:** USD/CAD error ${fxLine(Cc)}; bond yields ${f(Cc.score.us_y10.known, 2)} (US) and ${f(Cc.score.ca_y10.known, 2)} (Canada) against ${f(Cc.score.us_y10.noChange, 2)} and ${f(Cc.score.ca_y10.noChange, 2)} for no change. **Policy rates are still the weak spot:** the model's Fed rate averages ${f(mean(Cc.annual.map((a) => a.row[1][1])), 1)}% against an actual ${f(mean(Cc.annual.map((a) => a.row[1][2])), 1)}%, and its Bank of Canada rate ${f(mean(Cc.annual.map((a) => a.row[2][1])), 1)}% against ${f(mean(Cc.annual.map((a) => a.row[2][2])), 1)}%, because the neutral interest rate was much higher then than the model's fixed 0.3% (US) and 0.0% (Canada). The published real-time estimate of the neutral rate (Holston–Laubach–Williams) does not fix this: used at each start date it makes Bank of Canada errors worse (section "Many start dates").

So the model is useful for **"what would USD/CAD do if …"** questions (a stronger US dollar, an oil crash, a rate move by the Fed or the Bank of Canada, tariffs) and gets the direction and rough size of those effects right historically, but it cannot know in advance which of those things will happen.

The statistical work behind the equations (unit-root and cointegration tests, stability across periods, out-of-sample comparisons back to 1976) is in [ECONOMETRICS.md](ECONOMETRICS.md).

## What was changed in the model, and why

Each change fixes a specific failure seen in a replay. The first group was chosen on 2006–2026 and kept only if it helped, or did not hurt, both of those decades. The second group (December 2026) was chosen across all fourteen start dates and, where possible, estimated on 1976–1995 data that no backtest uses (see [ECONOMETRICS.md](ECONOMETRICS.md)). Each one is a standard piece of economics rather than a date-specific patch.

| Failure seen in the backtest | Change (\`js/engine.js\`) |
|---|---|
| USD/CAD followed oil too strongly after 2016 and missed the big moves (2008, 2014–15, 2022) | New USD/CAD equation: 70% of the US dollar's move against other major currencies, −0.10 log-points per log-point of oil, +0.3% per point of US tariff, closing 60% of the gap each month. In blind runs the US dollar index is a random walk with no direction. |
| Canada boomed for years whenever oil stayed high (growth tied to the oil *level* at the takeover date) | Growth responds to oil relative to its 3-year moving average: economies adapt to a new oil price. |
| Policy rates far too high in 2010–2015 and 2017–2019 | Neutral real rate lowered to 0.3% (US) and 0.0% (Canada), in line with post-2008 estimates (Holston–Laubach–Williams; Bank of Canada). |
| Central banks hiked straight after the 2008 and 2020 crashes | Forward guidance: once at the floor, no lift-off until unemployment is back near normal and core inflation is at target. Emergency cuts of up to 1.5 points in a crisis; 50–75 bp hikes when far behind. |
| Rates chased oil and food price spikes | Central banks react to core inflation: the oil, food and shortage parts of inflation are tracked separately and looked through. |
| Inflation missed the 2007–08 and 2021–22 food price surges | World food prices pass through to consumer prices, like oil. |
| Unemployment barely rose in 2008–09 and 2020 | Layoffs happen faster than rehiring (unemployment moves 30% of the way up per month, 12% of the way down). |
| Canadian unemployment fell while population boomed in 2022–24 | Newcomers join the labour force at once, while spending and hiring catch up over about two years. |
| _December 2026:_ the simulated Fed–BoC rate gap pushed USD/CAD the wrong way in every decade | The model's own rate gap no longer enters the USD/CAD equation (it was +4% per point). Its effect changes sign between 1996–2005 and 2006–2026, and removing it lowered the USD/CAD error at all fourteen start dates combined, in both modes. Rate changes a user imposes in a scenario still move the loonie by 4% per point. |
| _December 2026:_ bond yields fell 1.5–2.5 points too low in 1997–2005 and were worse than no change | Ten-year yields start from the market level at the takeover and move with policy: 0.45 pt per point of policy change (US); Canada's follows 0.8 of the US 10-year plus 0.14 of the BoC rate. Coefficients estimated on 1976–1995. They used to be pulled to a fixed long-run level, which the data (a random walk) does not support. |
| _December 2026:_ policy rates far too low in 1997–2001 | Intercept correction: the gap between the actual policy rate and the model's rule at the takeover (how the central bank then saw the neutral rate) is half carried forward, fading over about 3 years. Bank of Canada error across the fourteen starts falls by about a tenth in both modes; the Fed is unchanged, because its 1998–2000 rates reflect a boom the model does not foresee. |
| _December 2026:_ the Bank of Canada sat near zero in 1998–2002 because the model read 8–9% unemployment as deep slack | Canada's normal unemployment rate is half the long-run 6.2% and half the average of the ten years before the takeover (7.9% for a 1997 start, 6.4% for 2026). The US keeps a fixed 4.2%: blending made US unemployment worse after 2008. |

## Study case 0: ${Cc.title}

${caseTable(Cc)}

![USD/CAD 1996–2006](backtest/c-fx.svg)
![Policy rates 1996–2006](backtest/c-rates.svg)
![Unemployment 1996–2006](backtest/c-unemp.svg)
![Inflation 1996–2006](backtest/c-infl.svg)

**Year by year:**

${annualTable(Cc)}

**What still goes wrong.** Interest rates. The model's neutral real rate is a constant set for the 2010s–2020s:

| Average over the projected years | 1997–2005 | 2007–2015 | 2017–2025 | Model value |
|---|---|---|---|---|
| US real policy rate (Fed minus CPI inflation) | ${f(STRUCT.c.realUS, 2)} | ${f(STRUCT.a.realUS, 2)} | ${f(STRUCT.b.realUS, 2)} | neutral ${D.towns.US.rN} |
| Canada real policy rate | ${f(STRUCT.c.realCA, 2)} | ${f(STRUCT.a.realCA, 2)} | ${f(STRUCT.b.realCA, 2)} | neutral ${D.towns.CA.rN} |
| US unemployment | ${f(STRUCT.c.uUS, 2)} | ${f(STRUCT.a.uUS, 2)} | ${f(STRUCT.b.uUS, 2)} | normal ${D.towns.US.nairu} |
| Canada unemployment | ${f(STRUCT.c.uCA, 2)} | ${f(STRUCT.a.uCA, 2)} | ${f(STRUCT.b.uCA, 2)} | normal ${f(0.5 * D.towns.CA.nairu + 0.5 * avgAct('ca_u', 1996, 1996), 1)} for a 1997 start (blend, see above) |
| US 10-year yield | ${f(STRUCT.c.y10US, 2)} | ${f(STRUCT.a.y10US, 2)} | ${f(STRUCT.b.y10US, 2)} | starts from the market |
| Canada 10-year yield | ${f(STRUCT.c.y10CA, 2)} | ${f(STRUCT.a.y10CA, 2)} | ${f(STRUCT.b.y10CA, 2)} | starts from the market |

With a neutral rate that is too low, the model's central banks keep rates far too low in 1997–2001. Bond yields no longer suffer, because they start from the market level, and USD/CAD no longer depends on the simulated rate gap. Several ways of letting the neutral rate move were tested on all fourteen start dates (section "Many start dates"); only a fading carry-forward of the central bank's stance at the takeover helped, and it mainly helps Canada. The Fed's 1998–2000 rates reflect the late-1990s boom, which the model does not foresee.

## Study case 1: ${A.title}

${caseTable(A)}

![USD/CAD 2006–2016](backtest/a-fx.svg)
![Policy rates 2006–2016](backtest/a-rates.svg)
![Unemployment 2006–2016](backtest/a-unemp.svg)
![Inflation 2006–2016](backtest/a-infl.svg)

**Year by year** (annual averages; "model" is the events-aware median):

${annualTable(A)}

## Study case 2: ${B.title}

${caseTable(B)}

![USD/CAD 2016–2026](backtest/b-fx.svg)
![Policy rates 2016–2026](backtest/b-rates.svg)
![Unemployment 2016–2026](backtest/b-unemp.svg)
![Inflation 2016–2026](backtest/b-infl.svg)

**Year by year:**

${annualTable(B)}

_* partial year. Canadian CPI on FRED ends in ${caCpiEnd}._

## One year ahead: rolling takeovers

The model takes over every January (1997, 1998, …, ${LAST[0]}) and runs for 12 months. Error = average distance from the actual USD/CAD over those months.

| Takeovers | Events-aware | Blind | No change | Events-aware right direction after 12 months |
|---|---|---|---|---|
| 1997–2005 | ${f(R.c.known.mae, 3)} | ${f(R.c.blind.mae, 3)} | ${f(R.c.blind.rw, 3)} | ${pct(R.c.known.dir)} of ${R.c.known.n} |
| 2007–2015 | ${f(R.a.known.mae, 3)} | ${f(R.a.blind.mae, 3)} | ${f(R.a.blind.rw, 3)} | ${pct(R.a.known.dir)} of ${R.a.known.n} |
| 2016–2025 | ${f(R.b.known.mae, 3)} | ${f(R.b.blind.mae, 3)} | ${f(R.b.blind.rw, 3)} | ${pct(R.b.known.dir)} of ${R.b.known.n} |

## Many start dates

The model takes over every other January from 1997 to 2023 and runs for five years (to the data end for the last starts): ${MSTARTS.length} runs per mode, ${MSEEDS} seeds each. Average error over the projected months:

${MPER.map(([l, sel]) => `**${l}**\n\n| Variable | Events-aware | Blind | No change | Events-aware with the real-time HLW neutral rate |\n|---|---|---|---|---|\n` + MVARS.map((n) => `| ${NAMES[n]} | ${f(mAvg(M.known, n, sel), DEC(n))} | ${f(mAvg(M.blind, n, sel), DEC(n))} | ${f(mAvg(M.known, n, sel, 'rw'), DEC(n))} | ${f(mAvg(M.hlw, n, sel), DEC(n))} |`).join('\n')).join('\n\n')}

The last column replaces the model's fixed neutral real rates with the Holston–Laubach–Williams estimates available at each start (one-sided, from the New York Fed's real-time file, \`eval/hlw-rstar.json\`; e.g. US ${f(HLWR.US['1996Q3'], 1)}% and Canada ${f(HLWR.CA['1996Q3'], 1)}% for a 1997 start, ${f(HLWR.US['2016Q3'], 1)}% and ${f(HLWR.CA['2016Q3'], 1)}% for 2017). It helps the Fed rate in some years but makes the Bank of Canada rate much worse, because the estimated Canadian neutral rate stays at 1.2–2.5% while the Bank of Canada ran real rates near zero for most of 2002–2021. Other variants tried on the same runs and rejected: a neutral rate tied to the 10-year yield at the start (it fits the whole sample but fails when any decade is held out), the same with a fading effect, and a neutral rate that follows the model's own trend growth. Carrying forward half of the central bank's departure from the rule at the start, fading over three years, did help and is now in the model (see the table of changes).

## The USD/CAD equation on its own

To separate the exchange-rate equation from the rest of the model, it is fed the **actual** US dollar index, oil price and Fed–BoC gap (only USD/CAD itself is left to the equation), starting every January. A grid of slopes is searched on one decade and tested on the others. The engine sets $b_r = 0$: with the *actual* gap, a rate term helps in some decades, but its sign is not stable (see [ECONOMETRICS.md](ECONOMETRICS.md), section 3) and the model's *simulated* gap made USD/CAD worse.

$$
\\ln \\text{fair}_t = \\ln fx_0 + b_u\\,(\\ln \\text{usd}_t - \\ln \\text{usd}_0) + b_o\\,(\\ln W_t - \\ln W_0) + b_r\\,\\big((i^{US}_t - i^{CA}_t) - \\text{gap}_0\\big)
$$

$$
\\ln fx_t = \\ln fx_{t-1} + k\\,(\\ln \\text{fair}_t - \\ln fx_{t-1})
$$

$\\text{usd}$ is the Fed's dollar index against other advanced-economy currencies with Canada's ~30% weight taken out, $W$ is WTI, $i$ are policy rates, and subscript 0 marks 3-month averages before the start, so nothing after the start is used except the actual drivers.

| Equation | 12-month error, starts 1997–05 (out of sample) | 12-month error, starts 2007–15 | 12-month error, starts 2016–26 | 10-year error from 1997 (out of sample) | 10-year error from 2007 | 10-year error from 2016 |
|---|---|---|---|---|---|---|
| No change | ${f(eq[12].rwC, 4)} | ${f(eq[12].rwA, 4)} | ${f(eq[12].rwB, 4)} | ${f(eq[120].rwC, 4)} | ${f(eq[120].rwA, 4)} | ${f(eq[120].rwB, 4)} |
| Equation before 2026 (oil + rates) | ${f(eq[12].old.c, 4)} | ${f(eq[12].old.a, 4)} | ${f(eq[12].old.b, 4)} | ${f(eq[120].old.c, 4)} | ${f(eq[120].old.a, 4)} | ${f(eq[120].old.b, 4)} |
| Oil only (slope −0.2, as in 2006–15) | ${f(eq[12].oil.c, 4)} | ${f(eq[12].oil.a, 4)} | ${f(eq[12].oil.b, 4)} | ${f(eq[120].oil.c, 4)} | ${f(eq[120].oil.a, 4)} | ${f(eq[120].oil.b, 4)} |
| **Engine equation** (b_u ${ENGINE.bu}, b_o ${ENGINE.bo}, b_r ${ENGINE.br}, k ${ENGINE.k}) | **${f(eq[12].engine.c, 4)}** | **${f(eq[12].engine.a, 4)}** | **${f(eq[12].engine.b, 4)}** | **${f(eq[120].engine.c, 4)}** | **${f(eq[120].engine.a, 4)}** | **${f(eq[120].engine.b, 4)}** |
| Best 10-year slopes on 2007–15 (${Object.entries(eq[120].fitA.p).map(([k, v]) => `${k} ${v}`).join(', ')}) | – | – | – | ${f(eq[120].fitA.c, 4)} | ${f(eq[120].fitA.a, 4)} (fitted) | ${f(eq[120].fitA.b, 4)} |
| Best 10-year slopes on 2016–26 (${Object.entries(eq[120].fitB.p).map(([k, v]) => `${k} ${v}`).join(', ')}) | – | – | – | ${f(eq[120].fitB.c, 4)} | ${f(eq[120].fitB.a, 4)} | ${f(eq[120].fitB.b, 4)} (fitted) |
| Best 10-year slopes on 1997–05 (${Object.entries(eq[120].fitC.p).map(([k, v]) => `${k} ${v}`).join(', ')}) | – | – | – | ${f(eq[120].fitC.c, 4)} (fitted) | ${f(eq[120].fitC.a, 4)} | ${f(eq[120].fitC.b, 4)} |

Over ten years the equation beats no change in all three decades, including 1997–2005, which it was not fitted on. One year ahead it does not beat no change in 1997–2005: the loonie then drifted more slowly than the equation, and the decade's best fit wants a slower adjustment (k ${eq[120].fitC.p.k}) and no rate-gap term. The oil slope is the least stable part: about −0.15 to −0.2 before 2015, when oil-sands investment drove the loonie, and close to −0.05 since 2016. The engine uses −0.10.

![Equation from 1997](backtest/c-fx-equation.svg)
![Equation from 2007](backtest/a-fx-equation.svg)
![Equation from 2017](backtest/b-fx-equation.svg)

## How the test works

- **Period.** Before the takeover every driver follows published data. After it, the engine's equations take over (\`docs/METHODS.md\` §3–§4).
- **No look-ahead in blind runs.** The values the projection is anchored to (normal oil price, the FX starting point, spending and trade shares, tariffs, population growth) come from the data just before the takeover (\`anchorsAt()\` in \`js/engine.js\`). Industry episodes and news after the takeover are switched off.
- **Events-aware runs** (\`EcoEngine.setPeriod({start, takeover, end, known: true})\`, or the "events-aware" box in the app) replace only the inputs listed above with their actual paths. Interest rates, inflation, unemployment, bond yields, house prices, stocks, USD/CAD and all town accounts stay endogenous.
- **Randomness.** Each run uses ${SEEDS} seeds; "model" is the month-by-month median, and the band is the 10th–90th percentile.
- **Benchmark.** "No change" keeps each variable at its value in the December before the takeover.
- **Data.** FRED (\`scripts/fetch-actuals.mjs\` → \`js/actuals.js\`). Series FRED lacks (S&P 500 before Dec 2016, TSX, WCS discount, trade and spending shares, Canadian saving rate, population growth before 2021) use rounded published figures, marked "approx." in \`js/data.js\`.
- **Honesty about tuning.** The first group of changes was chosen by looking at 2006–2026, so those decades are partly in-sample. 1996–2006 was then added with the equations frozen and exposed the interest-rate failure. The December 2026 changes were judged on all fourteen start dates: the bond-yield slopes come from 1976–1995 data and the decision to drop the rate gap is backed by the 1996–2005 vs 2006–2026 sign change, but the Canadian unemployment blend (one of four variants tried) was picked on the same runs it is scored on. The cross-decade test of the exchange-rate equation is the cleanest out-of-sample evidence. Tariffs only mattered in 2018–19 and 2025, so the tariff term rests on little data.
`;
fs.writeFileSync(new URL('BACKTEST.md', OUT), md);
console.log(JSON.stringify({ c: Object.fromEntries(Object.entries(Cc.score).map(([k, v]) => [k, [v.known, v.blind, v.noChange, v.coverKnown].map((x) => +x.toFixed(3))])), cAnnual: Cc.annual.map((r) => [r.y, ...r.row.map((x) => x.map((v) => +(+v).toFixed(2)))]), a: { fx: A.score.fx, wins: wins(A, 'known') }, b: { fx: B.score.fx, wins: wins(B, 'known') }, R, eq12c: [eq[12].engine.c, eq[12].old.c, eq[12].rwC, eq[12].fitC.p, eq[12].fitC.c], eq120c: [eq[120].engine.c, eq[120].old.c, eq[120].rwC, eq[120].fitC.p, eq[120].fitC.c], eq120: { engine: eq[120].engine, rwA: eq[120].rwA, rwB: eq[120].rwB, fitA: eq[120].fitA, fitB: eq[120].fitB } }, null, 1));
console.log(MPER.map(([l, sel]) => `${l}\n` + ['known', 'blind', 'hlw'].map((k) => `  ${k.padEnd(6)} ` + MVARS.map((n) => `${n} ${f(mAvg(M[k], n, sel), DEC(n))}`).join(' ')).join('\n') + '\n  nochg  ' + MVARS.map((n) => `${n} ${f(mAvg(M.known, n, sel, 'rw'), DEC(n))}`).join(' ')).join('\n'));
