// Measure how grounded the end-of-run report is: every number and event word in the report is checked against
// the run's full facts.   node eval/run-report.mjs --strategy harness|oneshot [--model qwen2.5:3b] [--tag name]
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { ollamaLLM } from '../llm/ollama.mjs';

const require = createRequire(import.meta.url);
const { Sim, label, D } = require('../js/engine.js');
const prompts = require('../js/llm-prompts.js');
const H = require('../js/harness.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const strategy = arg('strategy', 'harness');
const model = arg('model', 'qwen2.5:3b');
const tag = arg('tag', `report-${strategy}-${model.replace(/[^a-z0-9.]/gi, '_')}`);

const ev = (o) => ({ label: '', town: 'both', months: 0, ramp: 1, variable: 'none', mode: 'none', value: 0, sector: 'none', tariff_sectors: [], reemploy_pct: 50, jobs_pct: 0, tariff_rate: 0, tariff_coverage_pct: 0, imposer: 'none', node: null, ...o });
const RUNS = [
  { id: 'seed2021-baseline', seed: 2021, scenarios: [] },
  { id: 'seed7-baseline', seed: 7, scenarios: [] },
  { id: 'war-oil', seed: 2021, scenarios: [{ prompt: 'A war pushes oil to $130 for a year from March 2027', plan: { title: 'Oil war 2027', interpretation: 'oil price goes to 130 $/bbl from 2027-03 for 12 months. US government spending +0.5% of GDP.', events: [
    ev({ kind: 'price_shock', variable: 'oil', mode: 'set', value: 130, start: '2027-03', months: 12, ramp: 2, label: 'War: oil → $130' }),
    ev({ kind: 'macro_shock', variable: 'gov_spending', mode: 'add', value: 0.5, town: 'US', start: '2027-03', months: 12, ramp: 3, label: 'US defense +0.5% GDP' })] } }] },
  { id: 'automation', seed: 2021, scenarios: [{ prompt: 'AI removes 40% of office jobs in the US from 2028', plan: { title: 'Office automation', interpretation: 'Automation removes 40% of offices & business services jobs in Liberty Falls from 2028-01.', events: [
    ev({ kind: 'sector_shock', sector: 'prof', town: 'US', start: '2028-01', jobs_pct: -40, value: 2, reemploy_pct: 50, ramp: 24, label: 'Automation: prof jobs -40%' })] } }] },
];

function run(seed, events) { const s = new Sim(seed, events); while (!s.done) s.stepMonth(); return s; }

const llm = ollamaLLM({ model });
const harness = H.createHarness({ llm, Sim, D, prompts });
const rows = [];
for (const R of RUNS) {
  const events = R.scenarios.flatMap((s) => s.plan.events);
  const sim = run(R.seed, events), base = run(R.seed, []);
  const facts = H.buildFacts({ sim, base, scenarios: R.scenarios, D, label });
  const t0 = Date.now(), calls0 = llm.stats.calls;
  const out = strategy === 'oneshot' ? await harness.reportOneshot(facts, null, prompts) : await harness.report(facts, null);
  // global grounding check against everything in the facts
  const story = out.text.replace(/_Try next:.*_/, ''); // the closing suggestion is not a claim about the run
  const chk = H.checkProse(story, JSON.stringify(facts));
  const nums = H.numbersIn(story).filter((x) => !(Number.isInteger(x) && x >= 2019 && x <= 2031));
  const row = { id: R.id, s: +((Date.now() - t0) / 1000).toFixed(1), calls: llm.stats.calls - calls0, words: out.text.split(/\s+/).length, numbers: nums.length, unsupported: chk.badNums, invented_events: chk.badEvents, stats: out.stats, text: out.text };
  rows.push(row);
  console.log(`${R.id.padEnd(20)} ${row.s}s ${row.calls} calls, ${row.words} words, ${row.numbers} numbers, unsupported ${chk.badNums.length} [${chk.badNums.slice(0, 8).join(', ')}], invented events [${chk.badEvents.join(', ')}] ${JSON.stringify(out.stats)}`);
}
const tot = rows.reduce((a, r) => a + r.numbers, 0), bad = rows.reduce((a, r) => a + r.unsupported.length, 0);
const summary = { tag, strategy, model, runs: rows.length, numbers: tot, unsupported: bad, grounded_pct: +(100 * (1 - bad / Math.max(1, tot))).toFixed(1), invented_events: rows.reduce((a, r) => a + r.invented_events.length, 0), avg_s: +(rows.reduce((a, r) => a + r.s, 0) / rows.length).toFixed(1) };
console.log('\n' + JSON.stringify(summary));
fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL(`./results/${tag}.json`, import.meta.url), JSON.stringify({ summary, rows }, null, 1));
