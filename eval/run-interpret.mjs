// Run the interpreter test set against a local Ollama model and score it.
//   node eval/run-interpret.mjs --strategy harness|oneshot [--set interpret|heldout] [--model qwen2.5:3b] [--only id1,id2] [--tag name]
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { ollamaLLM } from '../llm/ollama.mjs';
import { scoreCase } from './score.mjs';

const require = createRequire(import.meta.url);
const { Sim, label, D } = require('../js/engine.js');
const prompts = require('../js/llm-prompts.js');
const H = require('../js/harness.js');
const examples = require('../js/harness-examples.js');
const planSchema = JSON.parse(fs.readFileSync(new URL('../js/plan-schema.json', import.meta.url)));

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const strategy = arg('strategy', 'harness');
const model = arg('model', 'qwen2.5:3b');
const only = arg('only', '');
const tag = arg('tag', `${arg('set', 'interpret')}-${strategy}-${model.replace(/[^a-z0-9.]/gi, '_')}`);

const seed = 2021, m = 60;
// the same context the app sends (see scContext in js/app.js), at Jan 2026
function context() {
  const s = new Sim(seed); for (let i = 0; i <= m; i++) s.stepMonth();
  const b = new Sim(seed); while (!b.done) b.stepMonth();
  return {
    seed, current_month: label(m), current_start: '2026-01', historical_until: 'Dec 2025', projection_from: 'Jan 2026',
    current_values: { wti: +s.G.wti.toFixed(1), wcs: +s.G.wcs.toFixed(1), usdcad: +s.G.fx.toFixed(3), fed: s.macro.US.policy, boc: s.macro.CA.policy },
    baseline_annual: b.annual.map((r) => ({ year: r.year, wti: +r.wti.toFixed(1), usdcad: +r.fx.toFixed(3),
      US: { gdp_bn: +(r.US.gdp / 1e9).toFixed(2), real_growth: +r.US.realG.toFixed(2), cpi: +r.US.infl.toFixed(2), unemp: +r.US.u.toFixed(2), fed: r.US.policy, sp500: Math.round(r.US.eq) },
      CA: { gdp_bn_cad: +(r.CA.gdp / 1e9).toFixed(2), real_growth: +r.CA.realG.toFixed(2), cpi: +r.CA.infl.toFixed(2), unemp: +r.CA.u.toFixed(2), boc: r.CA.policy, tsx: Math.round(r.CA.eq) } })),
    existing_scenarios: [], towns: { US: 'Liberty Falls (1/1000 of the U.S.)', CA: 'Maple Ridge (1/1000 of Canada)' },
  };
}

const set = arg('set', 'interpret'); // interpret (tuning set) or heldout
const { cases } = JSON.parse(fs.readFileSync(new URL(`./${set}-cases.json`, import.meta.url)));
const list = only ? cases.filter((c) => only.split(',').includes(c.id)) : cases;
const llm = ollamaLLM({ model });
const harness = H.createHarness({ llm, Sim, D, prompts, planSchema, examples });
const ctx = context();

const rows = [];
let total = 0, perfect = 0;
for (const c of list) {
  const t0 = Date.now(), calls0 = llm.stats.calls;
  let plan = null, error = null, trace = null;
  try {
    const out = strategy === 'oneshot' ? await harness.oneshot(c.prompt, ctx) : await harness.interpret(c.prompt, ctx);
    plan = out.plan; trace = out.trace;
  } catch (e) { error = e.message; }
  const s = scoreCase(c, plan);
  total += s.score; if (s.perfect) perfect++;
  const row = { id: c.id, score: +s.score.toFixed(3), perfect: s.perfect, ms: Date.now() - t0, calls: llm.stats.calls - calls0, extras: s.extras, error, detail: s.detail, plan, trace };
  rows.push(row);
  const miss = s.detail.flatMap((d) => d.found === false ? [`missing ${JSON.stringify(d.match)}`] : d.checks ? Object.entries(d.checks).filter(([, v]) => !v).map(([k]) => k) : d.pass === false ? ['minCount'] : []);
  console.log(`${s.perfect ? '✓' : s.score >= 0.7 ? '~' : '✗'} ${c.id.padEnd(26)} ${s.score.toFixed(2)}  ${(row.ms / 1000).toFixed(1)}s ${row.calls} calls  ${error ? 'ERROR ' + error : ''}${miss.length ? 'fail: ' + miss.join(', ') : ''}${s.extras.length ? '  extra: ' + s.extras.join(', ') : ''}`);
}
const summary = { tag, strategy, model, n: list.length, mean: +(total / list.length).toFixed(3), perfect, avg_s: +(rows.reduce((a, r) => a + r.ms, 0) / list.length / 1000).toFixed(1), avg_calls: +(rows.reduce((a, r) => a + r.calls, 0) / list.length).toFixed(2) };
console.log('\n' + JSON.stringify(summary));
fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL(`./results/${tag}.json`, import.meta.url), JSON.stringify({ summary, rows }, null, 1));
