/* Prompts and post-processing for the scenario LLM. Shared by server.mjs (Node, via require)
 * and the in-browser model (js/webllm.js, via window.EcoLLMPrompts). */
(function (global) {
  const SYSTEM = `You translate a user's natural-language scenario into structured events for EcoSim, a monthly two-town macro simulator.
Towns: "US" = Liberty Falls (1/1000 of the U.S. economy, USD), "CA" = Maple Ridge (1/1000 of Canada, CAD). The timeline and the end of the real-data history are given in the context (default: Jan 2021 – Jan 2031, history until Dec 2025).
History months replay real data; later months are projected. Events may be placed anywhere in the timeline, including the past (counterfactual history).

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

  const REPORT_SYSTEM = `You are the economics correspondent for EcoSim, a two-town simulator: Liberty Falls (the U.S. at 1/1000 scale, USD) and Maple Ridge (Canada at 1/1000 scale, CAD). The period and the end of the real-data history are in the facts (period, history_until); after that the run is a simulated projection with random shocks.
You receive the facts of one finished run as JSON: annual results, the newsfeed (historical, projected and user "scenario" events), and, when the user added scenarios, the matching no-scenario baseline plus the biggest deviations from it.

Write an end-of-run report that tells the story of the decade in plain, vivid but precise language, the way a good newspaper explainer would:
- Start with a 1–2 sentence headline verdict (who came out ahead, and the one thing that defined the decade).
- Then walk through the decade chronologically in short sections (### headings with year ranges). Tie every turn in the numbers to the event that caused it, quoting dates (e.g. "In March 2027, when the war pushed WTI to $151…"), and explain the mechanism in a sentence (oil → inflation → central bank → mortgages/stocks; tariffs → lost exports → factory output → jobs, etc.).
- If user scenarios exist, give them a dedicated section: "### What your scenarios changed". Compare against the baseline with concrete deltas (GDP %, unemployment pp, inflation pp, rates, oil, revenue, stocks), mention when the peak effect happened, and how the two towns were affected differently. Be honest when an effect is small, delayed or counter-intuitive, and explain why.
- When automation/AI or other income shifts appear (automation_income_shift, wages/profits/consumer_spending/taxes deviations), explain who won and lost: workers' wages vs corporate profits, how much of the profit was retained rather than spent, why tax revenue fell even if GDP held up (wages carry income + payroll tax, automation profits a low effective rate), and the effect on deficits and stock prices.
- End with "### The scorecard" (3–5 bullets) and one closing line about what to try next (a scenario idea).
Rules: use ONLY numbers present in the facts (you may round, take differences and describe directions). Never invent events. Keep it about 450–700 words. Use markdown: ### headings, **bold** for key numbers, "- " bullets. No tables, no title line.`;

  // Small local models sometimes fill fields that don't apply to an event's kind; reset them.
  // The engine reads start as YYYY-MM; small models often write "Mar 2027" or "March 2027" instead.
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function normStart(s) {
    const t = String(s || '').trim();
    let m = /^(\d{4})(?:[-/ ](\d{1,2}))?/.exec(t);
    if (m) return m[1] + '-' + String(m[2] ? Math.min(12, Math.max(1, +m[2])) : 1).padStart(2, '0');
    m = /^([a-z]{3})[a-z]*\.?,? +(\d{4})/i.exec(t);
    if (m && MON.includes(m[1].toLowerCase())) return m[2] + '-' + String(MON.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0');
    return t;
  }

  function tidy(ev) {
    const e = { ...ev, start: normStart(ev.start), ramp: Math.max(1, Math.round(ev.ramp || 1)), months: Math.max(0, Math.round(ev.months || 0)) };
    if (e.kind !== 'sector_shock') Object.assign(e, { jobs_pct: 0, reemploy_pct: 50 });
    if (e.kind !== 'sector_shock' && e.kind !== 'tariff') e.sector = 'none';
    if (e.kind !== 'tariff') Object.assign(e, { tariff_sectors: [], tariff_rate: 0, tariff_coverage_pct: 0, imposer: 'none' });
    if (e.kind !== 'new_node') e.node = null;
    if (e.kind === 'price_shock' && ['oil', 'metals', 'ag', 'fx'].includes(e.variable)) e.town = 'both';
    return e;
  }

  // Clean a parsed plan: tidy each event and make sure there is a title.
  function finishPlan(plan) {
    const events = (plan.events || []).map(tidy);
    return { ...plan, title: (plan.title || '').trim() || events.map((e) => e.label).join(' · ') || 'Scenario', events };
  }

  const api = { SYSTEM, REPORT_SYSTEM, tidy, finishPlan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.EcoLLMPrompts = api;
})(typeof window !== 'undefined' ? window : globalThis);
