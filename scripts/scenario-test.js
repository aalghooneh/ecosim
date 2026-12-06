// Compare a scenario run against the baseline: node scripts/scenario-test.js
const { Sim, label } = require('../js/engine.js');
const run = (iv) => { const s = new Sim(2021, iv); while (!s.done) s.stepMonth(); return s; };
const scenario = JSON.parse(process.argv[2] || '[]');
const b = run([]), w = run(scenario);
const months = (process.argv[3] || '72,74,78,84,90,96,108').split(',').map(Number);
const f = (s, c, k, m) => s.T[c].hist[k][m];
const pct = (a, z) => ((a / z - 1) * 100).toFixed(2) + '%';
for (const m of months) {
  console.log(label(m).padEnd(8), 'WTI', b.G.hist.wti[m].toFixed(0).padStart(3), '→', w.G.hist.wti[m].toFixed(0).padStart(3),
    '| US CPI', f(b, 'US', 'infl', m).toFixed(2), '→', f(w, 'US', 'infl', m).toFixed(2),
    'Fed', f(b, 'US', 'policy', m).toFixed(2), '→', f(w, 'US', 'policy', m).toFixed(2),
    'unemp', f(b, 'US', 'u', m).toFixed(2), '→', f(w, 'US', 'u', m).toFixed(2),
    '| real GDP US', pct(f(w, 'US', 'real', m), f(b, 'US', 'real', m)), 'CA', pct(f(w, 'CA', 'real', m), f(b, 'CA', 'real', m)),
    '| CA nominal', pct(f(w, 'CA', 'N', m), f(b, 'CA', 'N', m)), 'CA tax rev', pct(f(w, 'CA', 'rev', m), f(b, 'CA', 'rev', m)),
    '| TSX', pct(f(w, 'CA', 'eq', m), f(b, 'CA', 'eq', m)), 'S&P', pct(f(w, 'US', 'eq', m), f(b, 'US', 'eq', m)));
}
console.log('scenario news:', w.events.filter((e) => e.user).map((e) => e.label + ' ' + e.text).join(' | '));
