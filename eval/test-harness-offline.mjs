// Runs the whole harness with a fake model that answers every call with empty/zero values, so only the
// deterministic parts (parsing, pinning, checks, dry runs) do the work. Used in CI: it needs no model,
// catches crashes, and shows the "floor" the harness reaches without any AI.   node eval/test-harness-offline.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { scoreCase } from './score.mjs';

const require = createRequire(import.meta.url);
const { Sim, label, D } = require('../js/engine.js');
const prompts = require('../js/llm-prompts.js');
const H = require('../js/harness.js');
const examples = require('../js/harness-examples.js');

// minimal schema-valid answer: first enum value, 0 for numbers, '' for strings, [] for arrays
function blankFor(schema) {
  if (schema.enum) return schema.enum[0];
  if (schema.type === 'object') return Object.fromEntries(Object.entries(schema.properties || {}).map(([k, v]) => [k, blankFor(v)]));
  if (schema.type === 'array') return [];
  if (schema.type === 'number' || schema.type === 'integer') return 0;
  return '';
}
const fake = {
  stats: { calls: 0 },
  async json({ schema }) { this.stats.calls++; const o = blankFor(schema); if (o.events) o.events = []; return o; },
  async text({ user }) { this.stats.calls++; return 'The numbers moved.'; },
};

const harness = H.createHarness({ llm: fake, Sim, D, prompts, examples });
const { cases } = JSON.parse(fs.readFileSync(new URL('./interpret-cases.json', import.meta.url)));
let total = 0, perfect = 0;
for (const c of cases) {
  const { plan } = await harness.interpret(c.prompt, { seed: 2021, current_start: '2026-01' });
  const s = scoreCase(c, plan);
  total += s.score; if (s.perfect) perfect++;
}
const mean = total / cases.length;
console.log(`offline (no model) interpret score: ${mean.toFixed(3)} mean, ${perfect}/${cases.length} perfect`);

// report pipeline with the fake model: must finish, and the fallback must keep every number grounded
const s = new Sim(2021); while (!s.done) s.stepMonth();
const facts = H.buildFacts({ sim: s, base: null, scenarios: [], D, label });
const rep = await harness.report(facts, null);
const chk = H.checkProse(rep.text.replace(/_Try next:.*_/, ''), JSON.stringify(facts));
console.log(`offline report: ${rep.text.split(/\s+/).length} words, unsupported numbers ${chk.badNums.length}, invented events ${chk.badEvents.length}`);
if (!(mean > 0.3) || chk.badNums.length || chk.badEvents.length) { console.error('offline harness test failed'); process.exit(1); }
