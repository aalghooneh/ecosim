// Backtest: run the simulator from 2016 with the model taking over at a chosen date, and compare what it produces
// with what actually happened (js/actuals.js, from FRED). Writes docs/BACKTEST.md and docs/backtest/*.svg.
//   node eval/backtest.mjs [--seeds 200]
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../js/engine.js');
const ACT = require('../js/actuals.js');
const D = E.D;

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SEEDS = +arg('seeds', 200);
const START = 2016;
const OUT = new URL('../docs/', import.meta.url);
fs.mkdirSync(new URL('backtest/', OUT), { recursive: true });

// ---------------------------------------------------------------- helpers
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const monthsFrom = (y0, n) => Array.from({ length: n }, (_, i) => ym(y0 + Math.floor(i / 12), i % 12 + 1));
const actual = (name, y, m) => ACT.at(name, ym(y, m));
const LAST = (() => { const s = ACT.monthly.fx; const n = s.values.length - 1; const [y, m] = s.start.split('-').map(Number); return [y + Math.floor((m - 1 + n) / 12), (m - 1 + n) % 12 + 1]; })();
const quantile = (xs, q) => { const a = [...xs].sort((p, r) => p - r); const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const f = (v, d = 2) => (v === undefined || v === null || Number.isNaN(v) ? '–' : Number(v).toFixed(d));

// monthly series pulled from a finished run
const SERIES = {
  fx: (s, m) => s.G.hist.fx[m], wti: (s, m) => s.G.hist.wti[m],
  fed: (s, m) => s.T.US.hist.policy[m], boc: (s, m) => s.T.CA.hist.policy[m],
  us_u: (s, m) => s.T.US.hist.u[m], ca_u: (s, m) => s.T.CA.hist.u[m],
  us_cpi: (s, m) => s.T.US.hist.infl[m], ca_cpi: (s, m) => s.T.CA.hist.infl[m],
  us_y10: (s, m) => s.T.US.hist.y10[m], ca_y10: (s, m) => s.T.CA.hist.y10[m],
};

// run many seeds for one period; returns per-series arrays [seed][month] plus annual rows
function ensemble(takeover, end, seeds) {
  E.setPeriod({ start: START, takeover, end });
  const runs = [];
  for (let k = 0; k < seeds; k++) {
    const s = new E.Sim(1000 + k); while (!s.done) s.stepMonth();
    const out = {}; for (const [n, g] of Object.entries(SERIES)) out[n] = s.G.hist.fx.map((_, m) => g(s, m));
    out.annual = s.annual.map((r) => ({ year: r.year, us_g: r.US.realG, ca_g: r.CA.realG }));
    runs.push(out);
  }
  E.setPeriod();
  return runs;
}
const band = (runs, name, m) => { const xs = runs.map((r) => r[name][m]); return { p10: quantile(xs, 0.1), p50: quantile(xs, 0.5), p90: quantile(xs, 0.9) }; };

// actual annual real GDP growth from quarterly SAAR growth rates
function actualAnnualGrowth(q) {
  let lvl = 100; const lv = q.values.map((g) => (lvl *= (1 + g / 100) ** 0.25));
  const y0 = +q.start.slice(0, 4), out = {};
  for (let y = y0 + 1; y0 + (lv.length / 4) > y; y++) {
    const a = lv.slice((y - y0) * 4, (y - y0) * 4 + 4), b = lv.slice((y - 1 - y0) * 4, (y - y0) * 4);
    if (a.length === 4) out[y] = (mean(a) / mean(b) - 1) * 100;
  }
  return out;
}
const ACT_G = { us: actualAnnualGrowth(ACT.quarterly.us_gdp), ca: actualAnnualGrowth(ACT.quarterly.ca_gdp) };

// ---------------------------------------------------------------- tiny SVG line chart
function svgChart({ title, x0, x1, lines, bands = [], unit = '', yfmt = (v) => v.toFixed(2), markers = [] }) {
  const W = 760, H = 300, L = 52, R = 14, T = 30, B = 30;
  const all = [...lines.flatMap((l) => l.pts.map((p) => p[1])), ...bands.flatMap((b) => [...b.lo.map((p) => p[1]), ...b.hi.map((p) => p[1])])].filter(Number.isFinite);
  let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const X = (t) => L + (t - x0) / (x1 - x0) * (W - L - R), Y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
  const path = (pts) => pts.filter((p) => Number.isFinite(p[1])).map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Helvetica,Arial,sans-serif" font-size="11">`;
  s += `<rect width="${W}" height="${H}" fill="#fff"/><text x="${L}" y="18" font-size="13" font-weight="bold" fill="#222">${title}</text>`;
  for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4; s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eee"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" fill="#666">${yfmt(v)}${unit}</text>`; }
  for (let y = Math.ceil(x0); y <= x1; y++) s += `<line x1="${X(y)}" x2="${X(y)}" y1="${T}" y2="${H - B}" stroke="#f3f3f3"/><text x="${X(y)}" y="${H - B + 16}" text-anchor="middle" fill="#666">${y}</text>`;
  for (const mk of markers) s += `<line x1="${X(mk.t)}" x2="${X(mk.t)}" y1="${T}" y2="${H - B}" stroke="#999" stroke-dasharray="4 3"/><text x="${X(mk.t) + 4}" y="${T + 12}" fill="#777">${mk.label}</text>`;
  for (const b of bands) s += `<path d="${path(b.lo)}${b.hi.slice().reverse().map((p) => `L${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('')}Z" fill="${b.color}" opacity="0.18"/>`;
  for (const l of lines) s += `<path d="${path(l.pts)}" fill="none" stroke="${l.color}" stroke-width="${l.width || 2}"${l.dash ? ' stroke-dasharray="6 4"' : ''}/>`;
  let lx = L + 8; const ly = H - 6;
  for (const l of lines) { s += `<line x1="${lx}" x2="${lx + 18}" y1="${ly - 4}" y2="${ly - 4}" stroke="${l.color}" stroke-width="2"${l.dash ? ' stroke-dasharray="6 4"' : ''}/><text x="${lx + 22}" y="${ly}" fill="#333">${l.name}</text>`; lx += 30 + l.name.length * 6; }
  for (const b of bands) { s += `<rect x="${lx}" y="${ly - 9}" width="18" height="9" fill="${b.color}" opacity="0.3"/><text x="${lx + 22}" y="${ly}" fill="#333">${b.name}</text>`; lx += 30 + b.name.length * 6; }
  return s + '</svg>';
}
const save = (name, svg) => fs.writeFileSync(new URL(`backtest/${name}.svg`, OUT), svg);

// ================================================================ test 1: model takes over in Jan 2017
const T1 = 2017, END1 = 2027;
const n1 = (LAST[0] - START) * 12 + LAST[1]; // months with actual data from Jan 2016
const runs1 = ensemble(T1, END1, SEEDS);
const proj = []; for (let m = (T1 - START) * 12; m < n1; m++) proj.push(m);
const tOf = (m) => START + m / 12;
const ymOf = (m) => [START + Math.floor(m / 12), m % 12 + 1];
const NAMES = { fx: 'USD/CAD', wti: 'WTI oil (US$ per barrel)', fed: 'Fed rate (%)', boc: 'BoC rate (%)', us_u: 'US unemployment (%)', ca_u: 'Canada unemployment (%)', us_cpi: 'US inflation (%)', ca_cpi: 'Canada inflation (%)', us_y10: 'US 10-year yield (%)', ca_y10: 'Canada 10-year yield (%)' };
function score(runs, name, months, originM) {
  const rows = months.map((m) => { const a = actual(name, ...ymOf(m)); return a === undefined ? null : { m, a, ...band(runs, name, m) }; }).filter(Boolean);
  const rw = actual(name, ...ymOf(originM - 1)); // no-change forecast: last value before the takeover
  return {
    n: rows.length, mae: mean(rows.map((r) => Math.abs(r.p50 - r.a))), rw: mean(rows.map((r) => Math.abs(rw - r.a))),
    cover: mean(rows.map((r) => (r.a >= r.p10 && r.a <= r.p90 ? 1 : 0))) * 100, rows, rwv: rw,
  };
}
const t1 = {}; for (const n of Object.keys(NAMES)) t1[n] = score(runs1, n, proj, (T1 - START) * 12);

function chart1(name, title, unit = '', yfmt) {
  const months = Array.from({ length: n1 }, (_, m) => m);
  const sc = t1[name];
  save(`t1-${name}`, svgChart({
    title, x0: START, x1: LAST[0] + LAST[1] / 12, unit, yfmt,
    markers: [{ t: T1, label: 'model takes over' }],
    bands: [{ name: 'model 10–90%', color: '#d9480f', lo: proj.map((m) => [tOf(m), band(runs1, name, m).p10]), hi: proj.map((m) => [tOf(m), band(runs1, name, m).p90]) }],
    lines: [
      { name: 'actual', color: '#222', pts: months.map((m) => [tOf(m), actual(name, ...ymOf(m))]) },
      { name: 'model median', color: '#d9480f', pts: months.map((m) => [tOf(m), m < proj[0] ? runs1[0][name][m] : band(runs1, name, m).p50]) },
      { name: 'no-change forecast', color: '#1c7ed6', dash: true, width: 1.5, pts: proj.map((m) => [tOf(m), sc.rwv]) },
    ],
  }));
}
chart1('fx', 'USD/CAD: model from Jan 2017 vs actual', '', (v) => v.toFixed(2));
chart1('wti', 'WTI oil, US$/bbl: model from Jan 2017 vs actual', '', (v) => v.toFixed(0));
chart1('fed', 'Fed rate, %: model from Jan 2017 vs actual', '', (v) => v.toFixed(1));
chart1('boc', 'Bank of Canada rate, %: model from Jan 2017 vs actual', '', (v) => v.toFixed(1));
chart1('ca_u', 'Canada unemployment, %: model from Jan 2017 vs actual', '', (v) => v.toFixed(1));
chart1('us_cpi', 'US inflation, %: model from Jan 2017 vs actual', '', (v) => v.toFixed(1));

// annual table for test 1
const annualRows = [];
for (let y = T1; y <= LAST[0]; y++) {
  const ms = Array.from({ length: 12 }, (_, i) => (y - START) * 12 + i).filter((m) => m < n1);
  const avgA = (n) => { const v = ms.map((m) => actual(n, ...ymOf(m))).filter((x) => x !== undefined); return v.length === ms.length ? mean(v) : undefined; };
  const avgM = (n) => quantile(runs1.map((r) => mean(ms.map((m) => r[n][m]))), 0.5);
  const g = (k) => quantile(runs1.map((r) => (r.annual.find((a) => a.year === y) || {})[k]).filter(Number.isFinite), 0.5);
  annualRows.push({ y, partial: ms.length < 12, fx: [avgM('fx'), avgA('fx')], wti: [avgM('wti'), avgA('wti')], usg: [g('us_g'), ACT_G.us[y]], cag: [g('ca_g'), ACT_G.ca[y]],
    uscpi: [avgM('us_cpi'), avgA('us_cpi')], cacpi: [avgM('ca_cpi'), avgA('ca_cpi')], fed: [avgM('fed'), avgA('fed')], boc: [avgM('boc'), avgA('boc')] });
}

// ================================================================ test 2: rolling takeovers, 12- and 24-month horizons
const ORIGINS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const t2 = [];
for (const o of ORIGINS) {
  const runs = ensemble(o, Math.min(2031, o + 3), Math.round(SEEDS / 2));
  const om = (o - START) * 12, rw = actual('fx', o - 1, 12);
  const at = (h) => { const m = om + h - 1; const a = actual('fx', ...ymOf(m)); return a === undefined ? null : { a, ...band(runs, 'fx', m) }; };
  const h12 = at(12), h24 = at(24);
  // average error over the first 12 months (all monthly points)
  const path = Array.from({ length: 12 }, (_, h) => at(h + 1)).filter(Boolean);
  t2.push({ o, rw, h12, h24, mae12: mean(path.map((p) => Math.abs(p.p50 - p.a))), rw12: mean(path.map((p) => Math.abs(rw - p.a))) });
}

// ================================================================ test 3: the USD/CAD rule given actual oil and rates
// The engine's projection rule (js/engine.js, globalStep):
//   fair_t  = fx0 - 0.004 (WTI_t - wti0) + 0.04 ((Fed_t - BoC_t) - diff0)
//   fx_t+1  = fx_t + 0.07 (fair_t - fx_t)           (expected path: the random term is left out)
// with fx0, wti0 = 3-month averages and diff0 = the rate gap just before the origin (no look-ahead).
const AM = (n) => ACT.monthly[n];
const idx = (y, m) => (y - 2015) * 12 + m - 1; // index into monthly actuals (start 2015-01)
const lastIdx = AM('fx').values.length - 1;
const val = (n, i) => AM(n).values[i];
function ruleFrom(i0, steps, coef = { oil: 0.004, rate: 0.04, speed: 0.07 }) {
  const avg3 = (n) => (val(n, i0 - 1) + val(n, i0 - 2) + val(n, i0 - 3)) / 3;
  const fx0 = avg3('fx'), wti0 = avg3('wti'), diff0 = val('fed', i0 - 1) - val('boc', i0 - 1);
  let fx = val('fx', i0 - 1); const out = [];
  for (let k = 0; k < steps && i0 + k <= lastIdx; k++) {
    const i = i0 + k; const boc = val('boc', i) ?? val('boc', i - 1);
    const fair = fx0 - coef.oil * (val('wti', i) - wti0) + coef.rate * ((val('fed', i) - boc) - diff0);
    fx += coef.speed * (fair - fx); out.push([i, fx, fair]);
  }
  return out;
}
// one long path from Jan 2016
const long = ruleFrom(idx(2016, 1), 200);
const tI = (i) => 2015 + i / 12;
const rw16 = val('fx', idx(2015, 12));
save('t3-fx-rule', svgChart({
  title: 'USD/CAD: the model’s rule fed with actual oil and interest rates, from Jan 2016',
  x0: 2016, x1: LAST[0] + LAST[1] / 12, yfmt: (v) => v.toFixed(2),
  lines: [
    { name: 'actual', color: '#222', pts: long.map(([i]) => [tI(i), val('fx', i)]) },
    { name: 'model rule', color: '#d9480f', pts: long.map(([i, fx]) => [tI(i), fx]) },
    { name: 'no-change forecast', color: '#1c7ed6', dash: true, width: 1.5, pts: long.map(([i]) => [tI(i), rw16]) },
  ],
}));
const longMae = mean(long.map(([i, fx]) => Math.abs(fx - val('fx', i)))), longRw = mean(long.map(([i]) => Math.abs(rw16 - val('fx', i))));
// rolling 12-month tests of the rule, every month from Jan 2016
const roll = [];
for (let i0 = idx(2016, 1); i0 + 11 <= lastIdx; i0++) {
  const p = ruleFrom(i0, 12); const a = val('fx', i0 + 11), rw = val('fx', i0 - 1);
  roll.push({ i0, err: Math.abs(p[11][1] - a), rw: Math.abs(rw - a), dirOk: Math.sign(p[11][1] - rw) === Math.sign(a - rw) });
}
const rollMae = mean(roll.map((r) => r.err)), rollRw = mean(roll.map((r) => r.rw)), rollDir = mean(roll.map((r) => (r.dirOk ? 1 : 0))) * 100, rollWin = mean(roll.map((r) => (r.err < r.rw ? 1 : 0))) * 100;
// least-squares fit of the level relation fx = a + b WTI + c (Fed - BoC) over all months (for comparison only)
function ols(rows) { // rows: [y, x1, x2]
  const n = rows.length, X = rows.map((r) => [1, r[1], r[2]]), y = rows.map((r) => r[0]);
  const XtX = [0, 1, 2].map((a) => [0, 1, 2].map((b) => X.reduce((s, r) => s + r[a] * r[b], 0))), Xty = [0, 1, 2].map((a) => X.reduce((s, r, k) => s + r[a] * y[k], 0));
  const inv = (M) => { const [[a, b, c], [d, e, g], [h, i, j]] = M; const A = e * j - g * i, B = -(d * j - g * h), C = d * i - e * h, det = a * A + b * B + c * C;
    return [[A, -(b * j - c * i), b * g - c * e], [B, a * j - c * h, -(a * g - c * d)], [C, -(a * i - b * h), a * e - b * d]].map((r) => r.map((v) => v / det)); };
  const Mi = inv(XtX), beta = Mi.map((r) => r.reduce((s, v, k) => s + v * Xty[k], 0));
  const res = y.map((v, k) => v - X[k].reduce((s, x, q) => s + x * beta[q], 0)), r2 = 1 - res.reduce((s, e) => s + e * e, 0) / y.reduce((s, v) => s + (v - mean(y)) ** 2, 0);
  return { beta, r2, n };
}
const fitRows = []; for (let i = idx(2016, 1); i <= lastIdx; i++) { const boc = val('boc', i); if (boc !== undefined) fitRows.push([val('fx', i), val('wti', i), val('fed', i) - boc]); }
const fit = ols(fitRows);
// the same rule with the fitted slopes (in-sample: shows the best this simple rule could do)
const rollFit = []; for (let i0 = idx(2016, 1); i0 + 11 <= lastIdx; i0++) { const p = ruleFrom(i0, 12, { oil: -fit.beta[1], rate: fit.beta[2], speed: 0.07 }); rollFit.push(Math.abs(p[11][1] - val('fx', i0 + 11))); }

// ================================================================ test 4: can a different rule do better? fit on 2016–2020, test on 2021–
const XR = {
  wti: (i) => val('wti', i), gap: (i) => val('fed', i) - (val('boc', i) ?? val('boc', i - 1)),
  y10: (i) => val('us_y10', i) - (val('ca_y10', i) ?? val('ca_y10', i - 1)), copper: (i) => Math.log(val('copper', i) ?? val('copper', i - 1)),
};
function olsK(rows) { // rows: {y, x:[...]}, returns [a, b1, b2, ...]
  const k = rows[0].x.length + 1, Mx = Array.from({ length: k }, () => Array(k + 1).fill(0));
  for (const r of rows) { const x = [1, ...r.x]; for (let a = 0; a < k; a++) { Mx[a][k] += x[a] * r.y; for (let b = 0; b < k; b++) Mx[a][b] += x[a] * x[b]; } }
  for (let c = 0; c < k; c++) { let p = c; for (let q = c + 1; q < k; q++) if (Math.abs(Mx[q][c]) > Math.abs(Mx[p][c])) p = q; [Mx[c], Mx[p]] = [Mx[p], Mx[c]];
    for (let q = 0; q < k; q++) if (q !== c) { const g = Mx[q][c] / Mx[c][c]; for (let z = c; z <= k; z++) Mx[q][z] -= g * Mx[c][z]; } }
  return Mx.map((row, i) => row[k] / row[i]);
}
function ruleTest(spec, beta, from, to, h = 12, speed = 0.07) {
  const e = [], w = [];
  for (let i0 = from; i0 + h - 1 <= to; i0++) {
    const base = spec.map((n) => (XR[n](i0 - 1) + XR[n](i0 - 2) + XR[n](i0 - 3)) / 3);
    const fx0 = (val('fx', i0 - 1) + val('fx', i0 - 2) + val('fx', i0 - 3)) / 3; let fx = val('fx', i0 - 1);
    for (let k = 0; k < h; k++) { const i = i0 + k; fx += speed * (fx0 + spec.reduce((s2, n, j) => s2 + beta[j] * (XR[n](i) - base[j]), 0) - fx); }
    e.push(Math.abs(fx - val('fx', i0 + h - 1))); w.push(Math.abs(val('fx', i0 - 1) - val('fx', i0 + h - 1)));
  }
  return { err: mean(e), rw: mean(w), n: e.length };
}
const TRAIN = [idx(2016, 1), idx(2020, 12)], TEST = [idx(2021, 1), lastIdx];
const fitSpec = (spec) => { const rows = []; for (let i = TRAIN[0]; i <= TRAIN[1]; i++) rows.push({ y: val('fx', i), x: spec.map((n) => XR[n](i)) }); return olsK(rows).slice(1); };
const LABEL = { wti: 'oil', gap: 'Fed–BoC gap', y10: '10-year yield gap', copper: 'log copper' };
const t4 = [
  ['The model\u2019s rule', ['wti', 'gap'], [-0.004, 0.04]],
  ['Model rule without oil', ['gap'], [0.04]],
  ['Model rule, oil only', ['wti'], [-0.004]],
  ...[['wti', 'gap'], ['gap'], ['y10'], ['copper', 'gap']].map((spec) => [`Fitted on 2016–2020: ${spec.map((n) => LABEL[n]).join(' + ')}`, spec, fitSpec(spec)]),
].map(([name, spec, beta]) => ({ name, slopes: spec.map((n, j) => `${LABEL[n]} ${beta[j] >= 0 ? '+' : ''}${f(beta[j], Math.abs(beta[j]) < 0.01 ? 4 : 3)}`).join(', '),
  test: ruleTest(spec, beta, TEST[0], TEST[1]), train: ruleTest(spec, beta, TRAIN[0] + 3, TRAIN[1]) }));
const bestT4 = t4.reduce((a, b) => (b.test.err < a.test.err ? b : a));

// ================================================================ write the report
const pct = (v) => f(v, 0) + '%';
const L = [];
L.push(`# Backtest: 2016–2026 against what actually happened

_Generated by \`node eval/backtest.mjs\` on ${new Date().toISOString().slice(0, 10)} (${SEEDS} random seeds; actual data from FRED up to ${ym(...LAST)}, see \`js/actuals.js\`). Rerun it after changing the model._

**Question.** EcoSim replays real history up to a "takeover" date and then runs on its own equations. If we start the model earlier and let it take over in the past, how close does it get to what really happened, and in particular to the USD/CAD exchange rate?

**Short answer.**

- **On its own, the model does not forecast USD/CAD better than assuming no change.** When the model takes over in Jan 2017 and projects everything itself, its median USD/CAD is off by ${f(t1.fx.mae, 3)} on average, against ${f(t1.fx.rw, 3)} for simply keeping the last rate. Taking over every January from 2017 to 2025, the average error over the next 12 months is ${f(mean(t2.map((r) => r.mae12)), 3)} for the model and ${f(mean(t2.map((r) => r.rw12)), 3)} for no change.
- **Even with the actual oil price and interest rates, the model's USD/CAD rule ${rollMae < rollRw ? 'only slightly beats' : 'does not beat'} no change** (12-month error ${f(rollMae, 3)} vs ${f(rollRw, 3)}; right direction ${pct(rollDir)} of the time). Its oil term is the problem: since 2016 the Canadian dollar has barely moved with oil (fitted slope ${f(fit.beta[1], 4)} per dollar against the model's −0.004), while the Fed–BoC rate gap does matter (fitted ${f(fit.beta[2], 3)} per point, model 0.04).
- **No simple rule we tried does clearly better.** Rules fitted on 2016–2020 and tested on 2021–${LAST[0]} do no better than no change (best: ${bestT4.name.toLowerCase()}, error ${f(bestT4.test.err, 3)} vs ${f(bestT4.test.rw, 3)}). This is the classic exchange-rate result (Meese and Rogoff, 1983): at 1–2 year horizons a random walk is very hard to beat.
- **Where the model does help:** ${(() => { const wins = Object.keys(NAMES).filter((n) => n !== 'fx' && t1[n].mae < t1[n].rw); return wins.length ? `for ${wins.map((n) => NAMES[n].replace(/ \(.*\)$/, '')).join(', ')} its median beats no change over Jan 2017–${ym(...LAST)} (for example the Fed rate: ${f(t1.fed.mae, 2)} vs ${f(t1.fed.rw, 2)} points), mostly because it pulls them back toward normal levels after a shock.` : 'none of the other variables beat no change either.'; })()}
- **Uncertainty bands.** The actual USD/CAD stayed inside the model's 10–90% band in ${pct(t1.fx.cover)} of the months after Jan 2017 (80% would be exact), so that band is about right, slightly wide. For oil, interest rates and unemployment the bands are too narrow (actual inside ${pct(mean(['wti', 'fed', 'us_u'].map((n) => t1[n].cover)))} of the time on average): the model's random shocks are milder than 2020–2023 turned out to be.

So EcoSim is useful for *what if* questions about USD/CAD (what a wider Fed–BoC gap or an oil shock would do, within the model) but it cannot predict where the exchange rate will be. Changing the oil slope toward zero would make its projections no worse and simpler (see Test 4).

## How the test works

- **Period.** The run starts in Jan ${START}. Before the takeover date every driver (GDP growth, inflation, unemployment, interest rates, oil, USD/CAD, stock indices, house prices…) follows published data. After it, the engine's equations take over (\`docs/METHODS.md\` §3–§4).
- **No look-ahead.** For a takeover before 2026, the values the projection is anchored to (normal oil price, the FX fair value, government spending and trade shares, tariffs, population growth) are read from the data just before the takeover (\`anchorsAt()\` in \`js/engine.js\`). Industry episodes and news that start after the takeover are switched off.
- **Randomness.** The projection has random shocks, so each test is run with ${SEEDS} seeds. "Model median" is the middle run month by month; the band is the 10th–90th percentile.
- **Benchmark.** The "no-change" forecast keeps each variable at its last value before the takeover. Beating it is the minimum bar for a forecast.
- **Data.** Actual values come from FRED (\`scripts/fetch-actuals.mjs\` → \`js/actuals.js\`). Series FRED lacks (TSX, WCS discount, trade and spending shares, Canadian saving rate) use rounded published figures and are marked in \`js/data.js\`.

## Test 1: the model takes over in January 2017

The model replays 2016 and then runs on its own for ten years. Error = average distance between the model median and the actual monthly value from Jan 2017 to ${ym(...LAST)}.

| Variable | Model median error | No-change error | Actual inside 10–90% band |
|---|---|---|---|
${Object.entries(NAMES).map(([n, label]) => `| ${label} | ${f(t1[n].mae, n === 'fx' ? 3 : 2)} | ${f(t1[n].rw, n === 'fx' ? 3 : 2)} | ${t1[n].n ? pct(t1[n].cover) : '–'} |`).join('\n')}

![USD/CAD](backtest/t1-fx.svg)
![WTI](backtest/t1-wti.svg)
![Fed](backtest/t1-fed.svg)
![BoC](backtest/t1-boc.svg)
![Canada unemployment](backtest/t1-ca_u.svg)
![US inflation](backtest/t1-us_cpi.svg)

**Year by year** (model median vs actual; annual averages, real GDP growth in %):

| Year | USD/CAD model | actual | WTI model | actual | US growth model | actual | CA growth model | actual | US CPI model | actual | Fed model | actual | BoC model | actual |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${annualRows.map((r) => `| ${r.y}${r.partial ? '*' : ''} | ${f(r.fx[0], 3)} | ${f(r.fx[1], 3)} | ${f(r.wti[0], 0)} | ${f(r.wti[1], 0)} | ${f(r.usg[0], 1)} | ${f(r.usg[1], 1)} | ${f(r.cag[0], 1)} | ${f(r.cag[1], 1)} | ${f(r.uscpi[0], 1)} | ${f(r.uscpi[1], 1)} | ${f(r.fed[0], 2)} | ${f(r.fed[1], 2)} | ${f(r.boc[0], 2)} | ${f(r.boc[1], 2)} |`).join('\n')}

\\* ${LAST[0]} is a partial year (data to ${ym(...LAST)}). "–" means FRED has no data yet (Canadian CPI ends in early 2025 on FRED; Canadian GDP is quarterly and lags).

**What it shows.** After the takeover the model's world is calm on average: steady growth, inflation near 2%, oil drifting back toward its recent average. It cannot foresee the pandemic (2020), the inflation surge and rate hikes (2021–23) or the 2025 tariffs, so it misses those years, as any model without hindsight would. Its median USD/CAD stays between ${f(Math.min(...annualRows.map((r) => r.fx[0])), 2)} and ${f(Math.max(...annualRows.map((r) => r.fx[0])), 2)}, while the actual yearly average ranged from ${f(Math.min(...annualRows.map((r) => r.fx[1]).filter(Number.isFinite)), 2)} to ${f(Math.max(...annualRows.map((r) => r.fx[1]).filter(Number.isFinite)), 2)}.

## Test 2: rolling takeovers, one to two years ahead

The model takes over every January from 2017 to 2025 (history replayed until then). USD/CAD at the 12- and 24-month horizon:

| Takeover | Last actual | 12 months later: model median | actual | model band 10–90% | 24 months later: model | actual | Avg. error, first 12 months: model | no-change |
|---|---|---|---|---|---|---|---|---|
${t2.map((r) => `| Jan ${r.o} | ${f(r.rw, 3)} | ${r.h12 ? f(r.h12.p50, 3) : '–'} | ${r.h12 ? f(r.h12.a, 3) : '–'} | ${r.h12 ? f(r.h12.p10, 2) + '–' + f(r.h12.p90, 2) : '–'} | ${r.h24 ? f(r.h24.p50, 3) : '–'} | ${r.h24 ? f(r.h24.a, 3) : '–'} | ${f(r.mae12, 3)} | ${f(r.rw12, 3)} |`).join('\n')}
| **Average** | | | | | | | **${f(mean(t2.map((r) => r.mae12)), 3)}** | **${f(mean(t2.map((r) => r.rw12)), 3)}** |

## Test 3: the USD/CAD rule, given the actual oil price and interest rates

This isolates the exchange-rate equation. Instead of the model's own oil and interest-rate paths, the rule is fed the actual monthly WTI price, Fed funds rate and Bank of Canada rate:

$$\\text{fair}_t = \\text{fx}_0 - 0.004\\,(\\text{WTI}_t - \\text{WTI}_0) + 0.04\\,\\big((i^{US}_t - i^{CA}_t) - \\text{gap}_0\\big), \\qquad \\text{fx}_{t+1} = \\text{fx}_t + 0.07\\,(\\text{fair}_t - \\text{fx}_t)$$

$\\text{fx}_0$ and $\\text{WTI}_0$ are 3-month averages before the start, and $\\text{gap}_0$ is the Fed–BoC gap just before it, so nothing after the start is used except the actual oil price and policy rates.

![USD/CAD rule](backtest/t3-fx-rule.svg)

| Test | Model rule | No-change |
|---|---|---|
| One path from Jan 2016 to ${ym(...LAST)}: average error | ${f(longMae, 3)} | ${f(longRw, 3)} |
| ${roll.length} rolling 12-month windows: average error at 12 months | ${f(rollMae, 3)} | ${f(rollRw, 3)} |
| Rolling windows: direction of the 12-month move right | ${pct(rollDir)} | – |
| Rolling windows: closer than no-change | ${pct(rollWin)} | – |

**How good are the slopes?** A least-squares fit of the level relation over Jan 2016–${ym(...LAST)} (${fit.n} months) gives

$$\\text{USD/CAD} \\approx ${f(fit.beta[0], 3)} ${fit.beta[1] < 0 ? '-' : '+'} ${f(Math.abs(fit.beta[1]), 4)}\\,\\text{WTI} ${fit.beta[2] < 0 ? '-' : '+'} ${f(Math.abs(fit.beta[2]), 3)}\\,(i^{US} - i^{CA}), \\qquad R^2 = ${f(fit.r2, 2)}$$

against the model's $-0.004$ per dollar of oil and $+0.04$ per point of rate gap. With the fitted slopes (in-sample, so an upper bound for this simple rule) the rolling 12-month error would be ${f(mean(rollFit), 3)}.

## Test 4: would a different USD/CAD rule do better?

Same setup as Test 3 (actual oil and rates, 12 months ahead, the model's adjustment speed of 0.07 per month). Rules marked "fitted" get their slopes from Jan 2016–Dec 2020 data only and are then tested on every 12-month window starting from Jan 2021, so the test years are out of sample.

| Rule | Slopes | Error 2021–${LAST[0]} | No-change | Error 2016–2020 | No-change |
|---|---|---|---|---|---|
${t4.map((r) => `| ${r.name} | ${r.slopes} | ${f(r.test.err, 3)} | ${f(r.test.rw, 3)} | ${f(r.train.err, 3)} | ${f(r.train.rw, 3)} |`).join('\n')}

Rules fitted on 2016–2020 look better than no change on those years but not afterwards: the relationship moved. Dropping the oil term costs nothing out of sample, and keeping it at the model's strength makes the rule worse.

## Caveats

- The test sets are one country pair and ten years; a few big shocks (COVID, the 2022 inflation, the 2025 tariffs) dominate the errors.
- Test 3 uses actual oil prices and interest rates, which nobody knows in advance. It measures the exchange-rate *mechanism*, not forecasting skill.
- The history for 2015–2020 uses FRED data where available and rounded published figures elsewhere; Canadian CPI after March 2025 and recent Canadian GDP are not on FRED yet.
- In the app you can run the same experiment: choose a start year, the year the model takes over, and an end year (see **Period** in the controls). The charts then show the actual data as a dotted line after the takeover.
`);
fs.writeFileSync(new URL('BACKTEST.md', OUT), L.join('\n'));
console.log(t4.map((r) => `${r.name}: ${r.test.err.toFixed(4)} vs ${r.test.rw.toFixed(4)}`).join('\n'));
console.log(JSON.stringify({ t1_fx: { mae: t1.fx.mae, rw: t1.fx.rw, cover: t1.fx.cover }, t2: { model: mean(t2.map((r) => r.mae12)), rw: mean(t2.map((r) => r.rw12)) }, t3: { longMae, longRw, rollMae, rollRw, rollDir, rollWin, fit: fit.beta.map((v) => +v.toFixed(4)), r2: +fit.r2.toFixed(2), rollFit: mean(rollFit) } }, null, 1));
