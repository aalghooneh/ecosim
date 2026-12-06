// EcoSim server: serves the static app and turns natural-language scenarios into
// structured simulation events using a free local model served by Ollama (structured outputs).
//   ollama pull qwen2.5:3b && node server.mjs      → http://127.0.0.1:8731
// Env: OLLAMA_HOST (default http://127.0.0.1:11434), OLLAMA_MODEL (default qwen2.5:3b), HOST, PORT.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8731);
const HOST = process.env.HOST || '127.0.0.1';
const OLLAMA = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');
const MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';

const SECTORS = ['oil', 'mining', 'agri', 'util', 'constr', 'manu', 'auto', 'tech', 'fin', 're', 'retail', 'trans', 'health', 'edu', 'hosp', 'prof', 'gov', 'media'];
const Sector = z.enum([...SECTORS, 'none']);
const Party = z.enum([...SECTORS, 'H', 'gov', 'port']);

const Event = z.object({
  kind: z.enum(['price_shock', 'macro_shock', 'sector_shock', 'tariff', 'new_node']),
  label: z.string().describe('Short label shown in the UI, e.g. "War: oil → $80"'),
  town: z.enum(['US', 'CA', 'both']),
  start: z.string().describe('Start month, YYYY-MM, between 2021-01 and 2030-12'),
  months: z.number().describe('Duration in months; 0 = permanent'),
  ramp: z.number().describe('Months to phase in (and phase out after the end); 1 = abrupt'),
  variable: z.enum(['oil', 'metals', 'ag', 'fx', 'equities', 'gdp_growth', 'inflation', 'unemployment',
    'house_price_growth', 'policy_rate', 'bond_yield', 'gov_spending', 'taxes', 'pop_growth', 'none']),
  mode: z.enum(['set', 'add', 'multiply', 'none']),
  value: z.number(),
  sector: Sector,
  tariff_sectors: z.array(Sector),
  reemploy_pct: z.number().describe('sector_shock with jobs_pct only: % of laid-off workers who eventually find new work (default 50; e.g. "only 30% find new jobs" = 30)'),
  jobs_pct: z.number().describe('sector_shock only: % change in jobs per unit of output in that sector (automation = negative)'),
  tariff_rate: z.number(),
  tariff_coverage_pct: z.number().describe('Share of that sector\'s cross-border exports the tariff covers, %'),
  imposer: z.enum(['US', 'CA', 'none']),
  node: z.object({
    key: z.string().describe('short lowercase id, letters only'),
    name: z.string(),
    short: z.string().describe('Building label, max ~16 chars'),
    icon: z.string().describe('one emoji'),
    zone: z.enum(['ind', 'com', 'civ']),
    gdp_share_pct: z.number().describe('Size at maturity as % of town GDP'),
    growth_pct: z.number().describe('Real growth per year after ramp-up'),
    jobs_share_pct: z.number().describe('Share of town jobs at maturity, %'),
    suppliers: z.array(z.object({ sector: Party, weight: z.number() })),
    customers: z.array(z.object({ sector: Party, weight: z.number() })),
  }).nullable(),
});
const Plan = z.object({
  title: z.string(),
  interpretation: z.string().describe('2-4 sentences: how the request was translated into simulation inputs and what the engine will then propagate on its own'),
  events: z.array(Event),
});

const SYSTEM = `You translate a user's natural-language scenario into structured events for EcoSim, a monthly two-town macro simulator.
Towns: "US" = Liberty Falls (1/1000 of the U.S. economy, USD), "CA" = Maple Ridge (1/1000 of Canada, CAD). Timeline Jan 2021 – Jan 2031.
Jan 2021–Dec 2025 replays calibrated history; later months are projected. Events may be placed anywhere in the timeline, including the past (counterfactual history).

Event kinds and how the engine uses them:
- price_shock: variable oil | metals | ag | fx | equities. mode "set" = target level (oil in US$/bbl WTI; fx = CAD per USD; equities and metals/ag are indices so prefer "multiply"), "multiply" = factor on the baseline path (1.3 = +30%), "add" = absolute add. Oil/metals/ag/fx are global (town "both"); equities are per town.
- macro_shock: variable gdp_growth (pp of annualized real growth), inflation (pp added to CPI YoY), unemployment (pp, shifts the level while active), house_price_growth (pp of YoY home-price growth), policy_rate (mode set = rate level in %, or add pp), bond_yield (pp), gov_spending (pp of GDP added to government spending, e.g. defense), taxes (pp of GDP extra revenue; negative = tax cut), pop_growth (pp per year).
- sector_shock: sector + value = pp change in that industry's annual real growth while active (e.g. -20 = deep slump, +15 = boom). Temporary shocks (months > 0) act on demand (output gap). Permanent shocks (months 0) are treated as productivity/structural and raise potential growth without overheating, so keep permanent values modest (+2 to +6 pp) and prefer a finite duration for booms. jobs_pct = % change in workers needed per unit of output in that sector (automation/AI replacing workers: e.g. -60 = 60% of the sector's jobs eliminated; 0 = no change). The engine converts displaced workers into higher unemployment (≈60% become unemployed, reabsorbed over ~3 years), moves the automated jobs' wages into corporate profits that are mostly retained (≈30% paid out) and taxed at a low effective rate, so consumer spending, payroll/income-tax revenue and deficits worsen while stocks rise. reemploy_pct = share of laid-off workers who eventually find new jobs (default 50); the rest stay long-term unemployed or leave the labour force. Office/white-collar jobs map to prof (offices & business services), fin (banking & insurance back offices) and, if mentioned, gov (admin) and media; emit one sector_shock per sector. Do NOT add separate unemployment, tax or equity events for automation. Any productivity gain (value) is an assumption: keep it modest (0 to +4 pp) and state it in interpretation.
- tariff: imposer (US or CA) puts tariff_rate % on imports of tariff_sectors from the other town. Emit ONE tariff event per sector with tariff_coverage_pct = the share of that sector's exports the product represents (e.g. softwood lumber ≈ 55% of Canada's mining/forestry exports to the US; steel ≈ 15% and aluminum ≈ 15% of Canadian manufacturing exports to the US; all goods = 100). The engine computes lost exports, sector hits on the exporter, customs revenue, price effects and import substitution itself. Use town = the imposer. Retaliation is a separate tariff event only if the user implies it.
- new_node: adds a new industry building to a town's map at start, ramping to maturity over ramp months. Fill node fully: suppliers = who it buys from, customers = who buys from it (sectors, or H households, gov, port = exports). Typical sizes: a data-center/tech hub 1–3% of GDP, a mine or LNG plant 0.5–2%.

Sector keys: oil (oil & gas), mining (mining, metals, forestry/lumber, steel ore), agri, util (power), constr, manu (factories incl. steel & aluminum mills, refineries), auto, tech, fin (banks & markets), re (real estate), retail, trans (logistics), health, edu, hosp (hotels & tourism), prof (offices/business services), gov, media. Wood/lumber → mining; steel/aluminum → manu and mining.

Rules:
- The engine already propagates second-order effects: oil prices feed inflation, Canadian growth, central-bank rates, bond yields, stocks and budgets; tariffs feed trade and prices; growth shocks feed unemployment and rates. Do NOT add separate inflation/rate events for effects the engine derives itself.
- Do add first-order effects implied by the story that the engine cannot infer (e.g. a war: oil price shock plus higher US defense spending and a stock-market dip; a pandemic: hospitality/oil sector slumps and a GDP shock).
- Fields that don't apply: variable "none", mode "none", value 0, sector "none", tariff_sectors [], jobs_pct 0, reemploy_pct 50, tariff_rate 0, tariff_coverage_pct 0, imposer "none", node null.
- Use the context (current sim month and baseline paths) to pick sensible levels. If the user gives a "from X to Y" price move and the baseline at that time differs from X, prefer reproducing the size of the move (multiply by Y/X) unless they clearly want the level Y; explain the choice in interpretation.
- If no start date is given, start at the current simulation month. "One year" = 12 months. Keep labels short.`;

const PLAN_SCHEMA = z.toJSONSchema(Plan);

async function ollamaChat(body) {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, keep_alive: '30m', ...body }),
  });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

async function interpret(prompt, context) {
  const r = await ollamaChat({
    stream: false,
    format: PLAN_SCHEMA,
    options: { temperature: 0.2, num_ctx: 8192 },
    messages: [
      { role: 'system', content: SYSTEM + '\nReply with JSON only, matching the schema.' },
      { role: 'user', content: `Simulation context:\n${JSON.stringify(context)}\n\nScenario request:\n${prompt}` },
    ],
  });
  const j = await r.json();
  let raw;
  try { raw = JSON.parse(j.message?.content || ''); } catch { throw new Error('The model did not return valid JSON.'); }
  const parsed = Plan.safeParse(raw);
  if (!parsed.success) throw new Error('Could not parse a scenario from the model response.');
  const events = parsed.data.events.map(tidy);
  return { ...parsed.data, title: parsed.data.title.trim() || events.map((e) => e.label).join(' · ') || 'Scenario', events };
}

// Small local models sometimes fill fields that don't apply to an event's kind; reset them.
function tidy(ev) {
  const e = { ...ev, ramp: Math.max(1, Math.round(ev.ramp || 1)), months: Math.max(0, Math.round(ev.months || 0)) };
  if (e.kind !== 'sector_shock') Object.assign(e, { jobs_pct: 0, reemploy_pct: 50 });
  if (e.kind !== 'sector_shock' && e.kind !== 'tariff') e.sector = 'none';
  if (e.kind !== 'tariff') Object.assign(e, { tariff_sectors: [], tariff_rate: 0, tariff_coverage_pct: 0, imposer: 'none' });
  if (e.kind !== 'new_node') e.node = null;
  if (e.kind === 'price_shock' && ['oil', 'metals', 'ag', 'fx'].includes(e.variable)) e.town = 'both';
  return e;
}

const REPORT_SYSTEM = `You are the economics correspondent for EcoSim, a two-town simulator: Liberty Falls (the U.S. at 1/1000 scale, USD) and Maple Ridge (Canada at 1/1000 scale, CAD), Jan 2021 – Jan 2031. Jan 2021–Dec 2025 replays calibrated history; 2026 onward is a simulated projection with random shocks.
You receive the facts of one finished run as JSON: annual results, the newsfeed (historical, projected and user "scenario" events), and, when the user added scenarios, the matching no-scenario baseline plus the biggest deviations from it.

Write an end-of-run report that tells the story of the decade in plain, vivid but precise language, the way a good newspaper explainer would:
- Start with a 1–2 sentence headline verdict (who came out ahead, and the one thing that defined the decade).
- Then walk through the decade chronologically in short sections (### headings with year ranges). Tie every turn in the numbers to the event that caused it, quoting dates (e.g. "In March 2027, when the war pushed WTI to $151…"), and explain the mechanism in a sentence (oil → inflation → central bank → mortgages/stocks; tariffs → lost exports → factory output → jobs, etc.).
- If user scenarios exist, give them a dedicated section: "### What your scenarios changed". Compare against the baseline with concrete deltas (GDP %, unemployment pp, inflation pp, rates, oil, revenue, stocks), mention when the peak effect happened, and how the two towns were affected differently. Be honest when an effect is small, delayed or counter-intuitive, and explain why.
- When automation/AI or other income shifts appear (automation_income_shift, wages/profits/consumer_spending/taxes deviations), explain who won and lost: workers' wages vs corporate profits, how much of the profit was retained rather than spent, why tax revenue fell even if GDP held up (wages carry income + payroll tax, automation profits a low effective rate), and the effect on deficits and stock prices.
- End with "### The scorecard" (3–5 bullets) and one closing line about what to try next (a scenario idea).
Rules: use ONLY numbers present in the facts (you may round, take differences and describe directions). Never invent events. Keep it about 450–700 words. Use markdown: ### headings, **bold** for key numbers, "- " bullets. No tables, no title line.`;

async function streamReport(facts, res) {
  const r = await ollamaChat({
    stream: true,
    options: { temperature: 0.5, num_ctx: 16384 },
    messages: [
      { role: 'system', content: REPORT_SYSTEM },
      { role: 'user', content: `Facts of this run:\n${JSON.stringify(facts)}` },
    ],
  });
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line) continue;
      const ev = JSON.parse(line);
      if (ev.error) throw new Error(ev.error);
      if (ev.message?.content) res.write(ev.message.content);
    }
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(here, rel));
  if (!file.startsWith(here + path.sep) || file.includes(`${path.sep}node_modules${path.sep}`) || !TYPES[path.extname(file)]) {
    res.writeHead(404); return res.end('Not found');
  }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, model: MODEL }));
  }
  if (req.method === 'POST' && req.url === '/api/interpret') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 200000) req.destroy(); });
    req.on('end', async () => {
      try {
        const { prompt, context } = JSON.parse(body || '{}');
        if (!prompt || typeof prompt !== 'string') throw new Error('Missing prompt');
        const t0 = Date.now();
        const plan = await interpret(prompt.slice(0, 2000), context || {});
        console.log(`[interpret] ${Date.now() - t0}ms · "${prompt.slice(0, 80)}" → ${plan.events.length} events`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ plan, source: MODEL }));
      } catch (e) {
        console.error('[interpret] error:', e.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  if (req.method === 'POST' && req.url === '/api/report') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 600000) req.destroy(); });
    req.on('end', async () => {
      let started = false;
      try {
        const { facts } = JSON.parse(body || '{}');
        if (!facts || typeof facts !== 'object') throw new Error('Missing facts');
        const t0 = Date.now();
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        started = true;
        await streamReport(facts, res);
        console.log(`[report] ${Date.now() - t0}ms`);
        res.end();
      } catch (e) {
        console.error('[report] error:', e.message);
        if (!started) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
        else { res.end(`\n\n_(Report interrupted: ${e.message})_`); }
      }
    });
    return;
  }
  if (req.method === 'GET') return serveStatic(req, res);
  res.writeHead(405); res.end();
});

server.listen(PORT, HOST, () => console.log(`EcoSim running at http://${HOST}:${PORT} · model ${MODEL} via ${OLLAMA}`));
