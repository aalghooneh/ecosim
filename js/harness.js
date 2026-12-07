/* EcoSim AI harness: makes a small local model (Qwen2.5-3B) reliable at the two AI jobs in the app.
 * Shared by the Node server (Ollama) and the browser (WebLLM); the caller passes an `llm` adapter:
 *   llm.json({system, user, schema, temperature, maxTokens}) -> object   (grammar-constrained)
 *   llm.text({system, user, temperature, maxTokens, onToken}) -> string
 *
 * Scenario interpretation pipeline (see docs/METHODS.md §8.7):
 *   1. analyze()   deterministic reading of the text: dates, durations, numbers, countries, tariff direction,
 *                  industries, event cues                                     (no model)
 *   2. retrieve()  the most similar worked examples from js/harness-examples.js (no model)
 *   3. route       model call 1: which events (kind + target + town), with a free-text "thinking" field first
 *   4. fill        model call per event group: only that kind's few fields, with kind-specific guidance
 *   5. pin         numbers and dates stated in the text override the model where the match is unambiguous
 *   6. verify      rule checks + a dry run of the simulator against the baseline (external feedback)
 *   7. repair      one model call per failing event with the specific complaints, then re-verify, then clamp
 *   8. explain     title from the model, interpretation written from the final events and the dry run
 */
(function (global) {
  'use strict';

  const SECTORS = ['oil', 'mining', 'agri', 'util', 'constr', 'manu', 'auto', 'tech', 'fin', 're', 'retail', 'trans', 'health', 'edu', 'hosp', 'prof', 'gov', 'media'];
  const VARIABLES = ['oil', 'metals', 'ag', 'fx', 'equities', 'gdp_growth', 'inflation', 'unemployment', 'house_price_growth', 'policy_rate', 'bond_yield', 'gov_spending', 'taxes', 'pop_growth'];
  const PRICE_VARS = ['oil', 'metals', 'ag', 'fx', 'equities'];
  const GLOBAL_PRICES = ['oil', 'metals', 'ag', 'fx'];
  const KINDS = ['price_shock', 'macro_shock', 'sector_shock', 'tariff', 'new_node'];
  const SECTOR_NAMES = { oil: 'oil & gas', mining: 'mining, metals & forestry', agri: 'agriculture', util: 'utilities', constr: 'construction', manu: 'manufacturing', auto: 'autos', tech: 'tech', fin: 'banking & insurance', re: 'real estate', retail: 'retail', trans: 'transport & logistics', health: 'healthcare', edu: 'education', hosp: 'hospitality & tourism', prof: 'offices & business services', gov: 'government', media: 'media' };
  const VAR_NAMES = { oil: 'oil price', metals: 'metals prices', ag: 'farm prices', fx: 'USD/CAD', equities: 'stocks', gdp_growth: 'GDP growth', inflation: 'inflation', unemployment: 'unemployment', house_price_growth: 'house-price growth', policy_rate: 'policy rate', bond_yield: '10-year yield', gov_spending: 'government spending', taxes: 'taxes', pop_growth: 'population growth' };

  // ---------------------------------------------------------------- 1. deterministic analysis
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const WORDNUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, eighteen: 18, eighteenth: 18, half: 0.5 };
  // words → industries; `cov` = typical share of that industry's cross-border exports a named product represents
  const LEXICON = [
    [/\bsteel\b/, 'manu', 15], [/\balumin(i)?um\b/, 'manu', 15], [/\bsoftwood\b|\blumber\b|\btimber\b|\bwood\b|\bforestry\b/, 'mining', 55],
    [/\bpotash\b|\bcopper\b|\bgold\b|\bnickel\b|\buranium\b|\bmines?\b|\bmining\b|\bmetals?\b|\bminerals?\b/, 'mining', 40],
    [/\bauto(s|mobiles?)?\b|\bcars?\b|\bvehicles?\b|\bauto parts\b|\bcarmakers?\b|\bev(s)?\b/, 'auto', 100],
    [/\bcrude\b|\boil\b|\bnatural gas\b|\blng\b|\bpipelines?\b|\brefiner(y|ies)\b|\benergy\b/, 'oil', 60],
    [/\bgrain\b|\bwheat\b|\bfood\b|\bfarms?\b|\bfarmers\b|\bagri(culture|cultural)?\b|\bcrops?\b|\bbeef\b|\bmeat\b|\bseafood\b|\bdairy\b|\bdrought\b/, 'agri', 50],
    [/\bsoftware\b|\btech\b|\bdata ?cent(er|re)s?\b|\bcloud\b|\bchips?\b|\bsemiconductors?\b/, 'tech', 60],
    [/\bbanks?\b(?! of canada)|\bbanking\b|\binsur(ers?|ance)\b|\bfinancial\b|\bfinance\b/, 'fin', 60],
    [/\boffices?\b|\bwhite[- ]collar\b|\bclerical\b|\badministrative\b|\bprofessional\b|\bconsult(ing|ants?)\b|\blawyers?\b|\baccount(ants|ing)\b/, 'prof', 60],
    [/\bfactor(y|ies)\b|\bmanufactur(ing|ers?)\b|\bmachinery\b|\bindustrial\b/, 'manu', 50],
    [/\bconstruction\b|\bhome ?build(ing|ers)\b|\bbuilders\b/, 'constr', 60],
    [/\bhotels?\b|\btouris(m|ts?)\b|\btravel\b|\brestaurants?\b|\bhospitality\b|\bairlines?\b/, 'hosp', 60],
    [/\bretail\b|\bshops?\b|\bstores?\b|\bmalls?\b|\bwholesale\b/, 'retail', 60],
    [/\btrucking\b|\brail(ways?)?\b|\blogistics\b|\bshipping\b|\bfreight\b|\btransport(ation)?\b|\bports?\b/, 'trans', 60],
    [/\bhospitals?\b|\bhealth ?care\b|\bdoctors?\b|\bnurses?\b|\bpharma\w*\b/, 'health', 60],
    [/\bschools?\b|\buniversit(y|ies)\b|\bteachers?\b|\beducation\b/, 'edu', 60],
    [/\bpublic sector\b|\bcivil serv\w+\b|\bgovernment (jobs|workers|employees)\b/, 'gov', 60],
    [/\bmedia\b|\bfilm\b|\bstreaming\b|\bstudios?\b|\bentertainment\b/, 'media', 60],
    [/\bpower\b|\belectricity\b|\butilit(y|ies)\b|\bhydro\b|\bnuclear\b/, 'util', 60],
    [/\breal estate\b|\blandlords?\b|\brentals?\b/, 're', 60],
  ];

  function normalize(text) {
    return ' ' + String(text).toLowerCase()
      .replace(/u\.s\.a?\.?/g, 'us').replace(/\bunited states\b|\bamerica\b|\bwashington\b|\bliberty falls\b|\bthe states\b/g, 'us').replace(/\bamericans?\b/g, 'us')
      .replace(/\bcanadians?\b|\bottawa\b|\bmaple ridge\b/g, 'canada')
      .replace(/’/g, "'").replace(/\s+/g, ' ') + ' ';
  }

  function ym(y, m) { return `${y}-${String(m).padStart(2, '0')}`; }

  function analyze(text, ctx) {
    const t = normalize(text);
    const A = { text: String(text), norm: t, dates: [], start: null, months: null, end: null, numbers: [], fromTo: null, toLevel: null,
      towns: [], both: false, imposer: null, mutual: false, sectors: [], coverage: {}, cues: [], sign: 0, allGoods: false, reemploy: null, jobsPct: null };

    // dates (explicit month+year, season words, ISO, bare years)
    const dateRe = /\b(?:(early|mid|late|end of|start of|beginning of)[- ]?)?(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?((?:19|20)\d\d)(?:-(\d{1,2}))?\b/g;
    let mm;
    while ((mm = dateRe.exec(t))) {
      const y = +mm[3]; if (y < 1996 || y > 2031) continue;
      let mo = 1;
      if (mm[4]) mo = +mm[4];
      else if (mm[2]) mo = MONTHS[mm[2]];
      else if (mm[1] === 'mid') mo = 7; else if (mm[1] === 'late' || mm[1] === 'end of') mo = 10;
      A.dates.push({ s: ym(y, mo), y, mo, i: mm.index, explicitMonth: !!(mm[2] || mm[4] || mm[1]) });
    }
    const span = /\bfrom (?:\w+ )?((?:19|20)\d\d) (?:to|until|through|till) (?:\w+ )?((?:19|20)\d\d)\b|\b((?:19|20)\d\d) ?[–-] ?((?:19|20)\d\d)\b/.exec(t);
    if (span) { const a = +(span[1] || span[3]), b = +(span[2] || span[4]); if (b > a) { A.end = b; A.months = (b - a) * 12; } }
    if (A.dates.length) A.start = A.dates[0].s;
    else if (/\bnext year\b/.test(t) && ctx && ctx.current_start) A.start = `${+ctx.current_start.slice(0, 4) + 1}-01`;
    // durations
    const dur = /\bfor (?:the next )?(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|eighteen|half a)\s*(year|month)s?\b|\b(\d+|one|two|three|four|five|six|nine|twelve|eighteen)[- ](year|month)\b(?! (?:bond|yield|treasur|note|mortgage|fixed|rate|government))/.exec(t);
    if (dur) {
      const raw = (dur[1] || dur[3]).replace('half a', 'half');
      const n = isNaN(raw) ? WORDNUM[raw] : +raw; const unit = dur[2] || dur[4];
      A.months = Math.round(unit === 'year' ? n * 12 : n);
    }
    if (/\bpermanent(ly)?\b|\bfor good\b|\bfrom now on\b/.test(t)) A.months = 0;

    // numbers with units (years excluded)
    const numRe = /(-|−|minus )?(\$|c\$|us\$)?\s?(\d+(?:\.\d+)?)\s*(%|percent|per ?cent|points?|pp|percentage points?|bps|basis points|\$|dollars?|bn|billion)?(\s*of (?:its |their )?gdp)?/g;
    while ((mm = numRe.exec(t))) {
      const v = +mm[3];
      if (!mm[2] && !mm[4] && v >= 1900 && v <= 2100) continue;
      if (t.slice(Math.max(0, mm.index - 1), mm.index) === '-' && /\d/.test(t[mm.index - 2] || '')) continue; // part of a range/ISO date
      let unit = '';
      if (mm[2] || /\$|dollar/.test(mm[4] || '')) unit = '$';
      else if (mm[5]) unit = 'gdp';
      else if (/%|percent|cent/.test(mm[4] || '')) unit = '%';
      else if (/point|pp/.test(mm[4] || '')) unit = 'pt';
      else if (/bps|basis/.test(mm[4] || '')) { unit = 'pt'; }
      let val = /bps|basis/.test(mm[4] || '') ? v / 100 : v;
      if (mm[1]) val = -val;
      // a bare number after "to/at" with a % elsewhere (e.g. "cuts rates to 1%") already has its unit; bare decimals like 1.55 stay unitless
      A.numbers.push({ v: val, unit, i: mm.index, raw: mm[0].trim() });
    }
    if (/\bhalf\b/.test(t) && !A.numbers.some((n) => n.unit === '%')) A.numbers.push({ v: 50, unit: '%', i: t.indexOf('half'), raw: 'half' });
    if (/\ba third\b|\bone third\b/.test(t)) A.numbers.push({ v: 33, unit: '%', i: t.search(/third/), raw: 'a third' });
    if (/\bdoubl(e|es|ed|ing)\b/.test(t)) A.double = true;
    const ft = /from \$?\s?(\d+(?:\.\d+)?)\s*(?:\$|dollars?|%)?\s*(?:a barrel |per barrel |\/bbl )?to \$?\s?(\d+(?:\.\d+)?)/.exec(t);
    if (ft && !(+ft[1] >= 1900 && +ft[1] <= 2100)) A.fromTo = { from: +ft[1], to: +ft[2] };
    const lv = /\b(?:to|at|hits?|reach(?:es)?|of)\s+(\$|c\$|us\$)?\s?(\d+(?:\.\d+)?)\s*(%|\$|dollars?)?/.exec(t);
    if (lv && !ft) { const v = +lv[2]; if (!(v >= 1900 && v <= 2100)) A.toLevel = { v, unit: lv[1] || /\$|dollar/.test(lv[3] || '') ? '$' : lv[3] === '%' ? '%' : '' }; }

    // direction
    const up = /\b(rise|rises|rising|rose|jump|jumps|jumped|surge|surges|soar|soars|boom|booms|spike|spikes|add|adds|adding|raise|raises|hike|hikes|boost|boosts|increase|increases|grow|grows|doubles?|higher|faster|climb|climbs)\b/.test(t);
    const down = /\b(fall|falls|fell|drop|drops|dropped|cut|cuts|crash|crashes|slump|slumps|knock|knocks|lose|loses|eliminat\w*|replac\w*|shut|shuts|plunge|plunges|collapse|collapses|decline|declines|lower|slower|shrink|shrinks|reduce|reduces|tumble|tumbles|weaken|weakens|sink|sinks)\b/.test(t);
    A.sign = up && !down ? 1 : down && !up ? -1 : 0;

    // countries
    const hasUS = /\bus\b|\bfed\b|\bfederal reserve\b/.test(t), hasCA = /\bcanad|\bbank of canada\b|\bboc\b|\bloonie\b/.test(t);
    A.both = /\bboth\b|\beach other\b|\bboth countries\b|\bnorth america\b|\bglobal(ly)?\b|\bworld(wide)?\b/.test(t) || (hasUS && hasCA && /\band\b/.test(t) && !/tariff|dut(y|ies)|levy/.test(t));
    if (hasUS) A.towns.push('US'); if (hasCA) A.towns.push('CA');

    // industries
    for (const [re, key, cov] of LEXICON) if (re.test(t) && !A.sectors.includes(key)) { A.sectors.push(key); A.coverage[key] = cov; }
    if (A.sectors.includes('manu') && /\bsteel\b/.test(t) && /\balumin/.test(t)) A.coverage.manu = 30;
    A.allGoods = /\ball (canadian |canada |us |american )?(goods|imports|exports|products)\b|\bacross the board\b|\beverything\b/.test(t);

    // event cues
    const cue = (k) => { if (!A.cues.includes(k)) A.cues.push(k); };
    const tariffy = /\btariffs?\b|\bdut(y|ies)\b|\blev(y|ies)\b|\bcounter-?tariffs?\b|\btrade war\b/.test(t);
    if (tariffy) {
      cue('tariff');
      if (/\beach other\b|\bboth (impose|put|slap|levy)/.test(t) || /\btrade war\b/.test(t)) A.mutual = true;
      const subj = /\b(us|canada)\b[^.;]{0,40}?\b(puts?|imposes?|slaps?|lev(y|ies)|places?|adds?|introduces?|announces?|raises?|hikes?|retaliates?|hits?)\b/.exec(t);
      const target = /\b(?:tariffs?|dut(?:y|ies)|levy|levies)\b[^.;]{0,40}?\bon (?:all )?(?:imports of |)(us|canada|canadian)\b/.exec(t) || /\bon (us|canada)(?:'s)? (?:imports|exports|goods|\w+)/.exec(t);
      if (subj) A.imposer = subj[1] === 'us' ? 'US' : 'CA';
      else if (target) A.imposer = target[1] === 'us' ? 'CA' : 'US';
      if (/\bcounter-?tariff|retaliat/.test(t) && !subj) A.imposer = hasCA && !/\bus (retaliat|counter)/.test(t) ? 'CA' : A.imposer;
    }
    const automation = /\bautomat\w*|\brobots?\b|\bai\b[^.]{0,30}\b(replac|eliminat|take|cut|wipe)\w*|\b(replac|eliminat|wipe|cut)\w*[^.]{0,30}\bjobs\b|\bjobs?\b[^.]{0,20}\b(lost|replaced|eliminated|automated)\b/.test(t);
    if (automation) {
      cue('automation');
      const jp = /(\d+(?:\.\d+)?)\s*%\s*of (?:the |all )?(?:[a-z-]+ ){0,4}(jobs|workers|positions|staff|roles|employees)/.exec(t) || /\b(half) of (?:the |all )?(?:[a-z-]+ ){0,3}(jobs|workers|positions|staff|roles|employees)/.exec(t);
      if (jp) A.jobsPct = jp[1] === 'half' ? -50 : -Number(jp[1]);
      const re = /(\d+(?:\.\d+)?)\s*%\s*(?:of (?:them|those|these|the laid-off|displaced)[^.]{0,30})?\s*(?:eventually |later |ever |will |)\b(find|get|land)\b/.exec(t);
      if (re) A.reemploy = +re[1];
      if (/\bno one\b[^.]{0,20}\b(finds?|gets?)\b/.test(t)) A.reemploy = 0;
    }
    if (/\b(opens?|opening|build(s|ing)?|new|construct\w*|launch\w*|set up|sets up)\b[^.]{0,40}\b(plant|mine|hub|factory|factories|data ?cent(er|re)s?|campus|refinery|terminal|facility|smelter|gigafactory|port|reactor|pipeline|industry)\b|\badd a node\b|\bnode\b/.test(t)
      || /\b(plant|mine|hub|factory|data ?cent(er|re)s?|campus|refinery|terminal|facility|smelter|gigafactory|reactor|fab)\b[^.]{0,30}\b(opens?|is built|gets built|comes online|starts operating|launch(es)?)\b/.test(t)) cue('new_node');
    if (/\bwar\b|\binvad|\binvasion\b|\bconflict\b|\bblockade\b/.test(t)) cue('war');
    if (/\bpandemic\b|\bepidemic\b|\blockdowns?\b|\boutbreak\b/.test(t)) cue('pandemic');
    if (/\boil\b|\bcrude\b|\bwti\b|\bbarrel\b|\bgas prices\b|\bpetrol\b/.test(t) && !tariffy) cue('oil');
    if (/\bmetals? prices?\b|\bcopper prices?\b|\bgold prices?\b|\bcommodit(y|ies)\b/.test(t)) cue('metals');
    if (/\bfood prices?\b|\bcrop prices?\b|\bgrain prices?\b|\bfarm prices?\b/.test(t)) cue('ag');
    if (/\bcanadian dollar\b|\bloonie\b|\busd\/?cad\b|\bexchange rate\b|\bper us dollar\b/.test(t)) cue('fx');
    if (/\bstocks?\b|\bstock market\b|\bequit(y|ies)\b|\bs&p\b|\btsx\b|\bshares?\b|\bmarkets? crash/.test(t)) cue('equities');
    if (/\b(policy |interest |overnight )?rates?\b/.test(t) && /\bfed\b|\bfederal reserve\b|\bbank of canada\b|\bboc\b|\bcentral bank|\binterest rates?\b|\bpolicy rate\b/.test(t)) cue('policy_rate');
    if (/\byields?\b|\bbonds?\b|\btreasur(y|ies)\b/.test(t)) cue('bond_yield');
    if (/\binflation\b|\bcpi\b|\bcost of living\b/.test(t)) cue('inflation');
    if (/\bunemployment\b|\bjobless\b/.test(t)) cue('unemployment');
    if (/\brecession\b|\bgdp growth\b|\beconom(y|ic growth)\b[^.]{0,20}\b(shrink|slow|contract|boom|grow)|\bdepression\b|\bslowdown\b/.test(t)) cue('gdp_growth');
    if (/\bdefen[cs]e\b|\bmilitary\b|\bstimulus\b|\binfrastructure\b|\bgovernment spending\b|\bpublic spending\b|\bspending\b/.test(t)) cue('gov_spending');
    if (/\btax(es)?\b/.test(t) && !tariffy) cue('taxes');
    if (/\b(house|home|housing|property) prices?\b|\bhousing (crash|boom|bubble|market)\b|\bhome values?\b/.test(t)) cue('house_price_growth');
    if (/\bimmigration\b|\bpopulation\b|\bimmigrants?\b|\bnewcomers\b/.test(t)) cue('pop_growth');
    const priceSectors = (A.cues.includes('oil') ? ['oil'] : []).concat(A.cues.includes('metals') ? ['mining'] : []).concat(A.cues.includes('ag') ? ['agri'] : []);
    if (A.sectors.some((x) => !priceSectors.includes(x)) && !tariffy && !automation && !A.cues.includes('new_node') && /\b(boom|booms|slump|slumps|grows?|shrinks?|strike|drought|faster|slower|collapse|shuts? down|surge|hit|hits|crisis)\b/.test(t)) cue('sector');
    return A;
  }

  // ---------------------------------------------------------------- 2. retrieval of worked examples
  function features(A) {
    const f = new Set();
    for (const c of A.cues) f.add('c:' + c);
    for (const s of A.sectors) f.add('s:' + s);
    for (const tw of A.towns) f.add('t:' + tw);
    if (A.imposer) f.add('imp:' + A.imposer);
    if (A.fromTo) f.add('fromTo');
    if (A.allGoods) f.add('all');
    return f;
  }
  const words = (s) => new Set(String(s).toLowerCase().match(/[a-z]{4,}/g) || []);
  function similarity(A, ex) {
    const fa = features(A), fb = ex._f;
    let sc = 0;
    for (const x of fa) if (fb.has(x)) sc += x.startsWith('c:') ? 3 : x.startsWith('s:') ? 1.5 : 1;
    const wa = words(A.text), wb = ex._w; let inter = 0; for (const w of wa) if (wb.has(w)) inter++;
    return sc + 2 * inter / Math.max(1, wa.size + wb.size - inter);
  }

  // ---------------------------------------------------------------- schemas for the small model calls
  const str = (max) => ({ type: 'string', maxLength: max });
  const ROUTE_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['thinking', 'title', 'events'],
    properties: {
      thinking: str(400),
      title: str(60),
      events: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['kind', 'target', 'town', 'about'],
        properties: { kind: { enum: KINDS }, target: { enum: [...VARIABLES, ...SECTORS, 'new_industry'] }, town: { enum: ['US', 'CA', 'both'] }, about: str(120) } } },
    },
  };
  const DATE = { type: 'string', pattern: '^20[23][0-9]-(0[1-9]|1[0-2])$' };
  const FILL_SCHEMA = {
    price_shock: { thinking: str(300), mode: { enum: ['set', 'multiply', 'add'] }, value: { type: 'number' }, start: DATE, months: { type: 'integer' }, ramp: { type: 'integer' } },
    macro_shock: { thinking: str(300), mode: { enum: ['add', 'set'] }, value: { type: 'number' }, start: DATE, months: { type: 'integer' }, ramp: { type: 'integer' } },
    sector_shock: { thinking: str(300), value: { type: 'number' }, jobs_pct: { type: 'number' }, reemploy_pct: { type: 'number' }, start: DATE, months: { type: 'integer' }, ramp: { type: 'integer' } },
    tariff: { thinking: str(300), imposer: { enum: ['US', 'CA'] }, tariff_rate: { type: 'number' }, start: DATE, months: { type: 'integer' } },
    new_node: { thinking: str(300), name: str(40), short: str(16), icon: str(4), zone: { enum: ['ind', 'com', 'civ'] }, gdp_share_pct: { type: 'number' }, growth_pct: { type: 'number' }, jobs_share_pct: { type: 'number' },
      suppliers: { type: 'array', maxItems: 4, items: { type: 'object', additionalProperties: false, required: ['sector', 'weight'], properties: { sector: { enum: [...SECTORS, 'H', 'gov', 'port'] }, weight: { type: 'number' } } } },
      customers: { type: 'array', maxItems: 4, items: { type: 'object', additionalProperties: false, required: ['sector', 'weight'], properties: { sector: { enum: [...SECTORS, 'H', 'gov', 'port'] }, weight: { type: 'number' } } } },
      start: DATE, ramp: { type: 'integer' } },
  };
  const fillSchema = (kind) => ({ type: 'object', additionalProperties: false, required: Object.keys(FILL_SCHEMA[kind]), properties: FILL_SCHEMA[kind] });

  // ---------------------------------------------------------------- prompts (short, delimited, one job each)
  const ROUTE_SYSTEM = `You split an economic scenario into simulator events. Towns: US and CA (Canada).
Event kinds:
- price_shock: target oil | metals | ag | fx | equities (a price or market level moves)
- macro_shock: target gdp_growth | inflation | unemployment | house_price_growth | policy_rate | bond_yield | gov_spending | taxes | pop_growth
- sector_shock: target = one industry (its growth changes, or automation removes its jobs)
- tariff: target = one industry of the EXPORTING country that is taxed; town = the country imposing it. One event per industry.
- new_node: target new_industry (a new plant, mine, hub or data center is built)
Industries: oil, mining (also lumber, metals, potash), agri, util, constr, manu (also steel, aluminum), auto, tech, fin (banks, insurers), re, retail, trans, health, edu, hosp (tourism, travel), prof (offices), gov, media.
Rules: only add events the text states or clearly implies. The simulator already derives inflation, interest rates, unemployment, stocks and trade effects by itself, so never add those as extra events unless the text names them directly. A war usually means an oil price_shock (plus gov_spending and an equities dip if a big war). Automation = sector_shock in the affected industry. Oil, metals, ag and fx are global: town both.
First write brief thinking, then a short title, then the events. "about" restates that event's details from the text (numbers, dates).`;

  const FILL_GUIDE = {
    price_shock: `Fill one price_shock. mode "set" = the price goes TO a level (oil in US$/barrel WTI; fx = Canadian dollars per US dollar, e.g. 1.45). mode "multiply" = factor on the normal path (1.3 = +30%, 0.7 = -30%). Equities, metals and ag: use multiply. If the text says "from $X to $Y" and the normal price at that time is not about X, use multiply with Y/X.`,
    macro_shock: `Fill one macro_shock. mode "add" = percentage points added while active (gdp_growth, inflation, unemployment, house_price_growth, bond_yield, pop_growth; gov_spending and taxes in % of GDP, a tax cut is negative). policy_rate: "to X%" = mode set value X; "by X points" = mode add value ±X. Falls and cuts are negative.`,
    sector_shock: `Fill one sector_shock. value = change in that industry's yearly growth in percentage points (boom +5 to +20, slump -10 to -40, pandemic shutdown -30 to -60). Automation: jobs_pct = minus the share of jobs removed (40% of jobs = -40), value = a modest productivity gain 0 to 3, reemploy_pct = share who find new jobs (default 50). No automation: jobs_pct 0, reemploy_pct 50. Permanent changes (months 0) must stay small (|value| <= 5).`,
    tariff: `Fill one tariff. imposer = the country that charges the tariff (it taxes imports from the other country). tariff_rate in %. A counter-tariff or retaliation is imposed by the country that retaliates.`,
    new_node: `Fill one new industry. gdp_share_pct = size at maturity in % of town GDP (data center hub 1-3, mine or LNG plant 0.5-2, big factory 0.5-1.5). growth_pct = yearly real growth after ramp (2-6). jobs_share_pct = share of town jobs (usually below gdp share for capital-heavy plants). suppliers = who it buys from; customers = who buys from it (H = households, gov, port = exports). ramp = months to build (12-36). zone: ind (industrial), com (commercial), civ (civic).`,
  };
  const DATES_GUIDE = `start = YYYY-MM (a bare year means January; mid-year = July; "early" = January). months = duration (0 = permanent or no end given; "a year" = 12). ramp = months to phase in (1 = abrupt, 2-3 for prices, 6-12 for gradual changes).`;

  function routeUser(A, ctx, exs) {
    const shots = exs.map((e) => `Text: ${e.text}\nEvents: ${e.items.map((i) => `${i.kind}/${i.target}/${i.town}: ${i.about}`).join(' | ')}`).join('\n\n');
    return `Examples:\n${shots}\n\nReading of the text (by a parser, may be incomplete): ${hintLine(A, ctx)}\n\n### Text\n${A.text}`;
  }
  function hintLine(A, ctx) {
    const h = [];
    if (A.start) h.push(`starts ${A.start}`); else if (ctx && ctx.current_start) h.push(`no date given → starts ${ctx.current_start}`);
    if (A.months !== null) h.push(`lasts ${A.months ? A.months + ' months' : 'permanently'}`);
    if (A.imposer) h.push(`tariff imposed by ${A.imposer}${A.mutual ? ' and also by the other country' : ''}`);
    if (A.sectors.length) h.push(`industries: ${A.sectors.join(', ')}`);
    if (A.allGoods) h.push('all goods');
    if (A.fromTo) h.push(`price from ${A.fromTo.from} to ${A.fromTo.to}`);
    if (A.jobsPct !== null) h.push(`jobs removed ${-A.jobsPct}%`);
    if (A.reemploy !== null) h.push(`${A.reemploy}% find new jobs`);
    if (A.numbers.length) h.push('numbers: ' + A.numbers.map((n) => n.raw).join(', '));
    return h.join('; ') || 'nothing detected';
  }

  // ---------------------------------------------------------------- helpers
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const num = (x, d = 0) => (Number.isFinite(+x) ? +x : d);
  function blank() {
    return { kind: 'macro_shock', label: '', town: 'both', start: '', months: 0, ramp: 1, variable: 'none', mode: 'none', value: 0, sector: 'none',
      tariff_sectors: [], reemploy_pct: 50, jobs_pct: 0, tariff_rate: 0, tariff_coverage_pct: 0, imposer: 'none', node: null };
  }
  function monthsBetween(a, b) { return (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7)); }
  // dates must fall inside the simulated period (default Jan 2021 – Dec 2030)
  let PERIOD = { first: '2021-01', last: '2030-12' };
  function validDate(s) { return /^20[123]\d-(0[1-9]|1[0-2])$/.test(s || '') && s >= PERIOD.first && s <= PERIOD.last; }
  function fmtNum(v) { return Math.abs(v) >= 100 ? Math.round(v).toString() : (+v.toFixed(2)).toString(); }

  // ---------------------------------------------------------------- the harness
  function createHarness({ llm, Sim, D, prompts, planSchema, examples, log, setPeriod }) {
    // Use the caller's simulated period for parsing and dry runs. On the server the engine is shared between requests,
    // so the period is re-applied right before every (synchronous) simulation.
    function usePeriod(ctx) {
      const p = ctx && ctx.period;
      if (setPeriod) {
        const want = p || { start: 2021, takeover: 2026, end: 2031 }; // callers without a period get the default
        if (want.start !== D.T0 || want.takeover !== D.TP || want.end !== D.END || !!want.known !== !!D.KNOWN) setPeriod(want);
      }
      PERIOD = { first: `${D.T0}-01`, last: `${(D.END || D.T0 + D.MONTHS / 12) - 1}-12` };
    }
    const EX = (examples || (global.EcoHarnessExamples || [])).map((e) => {
      const A = analyze(e.text, { current_start: '2026-01' });
      return { ...e, _f: features(A), _w: words(e.text) };
    });
    const trace = (T, step, data) => { T.push({ step, ...data }); if (log) log(step, data); };

    // baseline values at a month (for "from X to Y" and for reasonableness checks)
    const baseCache = {};
    let curCtx = null;
    function baselineAt(seed, start) {
      usePeriod(curCtx);
      const key = `${seed}|${start}|${D.T0}|${D.TP}|${D.END}`;
      if (baseCache[key]) return baseCache[key];
      const s = new Sim(seed || 2021, []);
      const m = (+start.slice(0, 4) - D.T0) * 12 + (+start.slice(5, 7) - 1);
      while (!s.done && s.m < m) s.stepMonth();
      return (baseCache[key] = { oil: s.G.wti, metals: s.G.metals, ag: s.G.ag, fx: s.G.fx, equitiesUS: s.macro.US.eq, fed: s.macro.US.policy, boc: s.macro.CA.policy });
    }

    function retrieve(A, k, kind) {
      const pool = kind ? EX.filter((e) => e.items.some((i) => i.kind === kind)) : EX;
      return pool.map((e) => ({ e, s: similarity(A, e) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.e);
    }

    // ---- step 3: route
    async function route(A, ctx, T) {
      const exs = retrieve(A, 4);
      const out = await llm.json({ system: ROUTE_SYSTEM, user: routeUser(A, ctx, exs), schema: ROUTE_SCHEMA, temperature: 0.1, maxTokens: 700 });
      trace(T, 'route', { examples: exs.map((e) => e.text), out });
      let items = (out.events || []).map((i) => ({ ...i }));
      // normalise identities the model can mix up
      for (const it of items) {
        if (it.kind === 'price_shock' && !PRICE_VARS.includes(it.target)) it.kind = VARIABLES.includes(it.target) ? 'macro_shock' : SECTORS.includes(it.target) ? 'sector_shock' : it.kind;
        if (it.kind === 'macro_shock' && PRICE_VARS.includes(it.target)) it.kind = 'price_shock';
        if ((it.kind === 'sector_shock' || it.kind === 'tariff') && !SECTORS.includes(it.target)) it.kind = PRICE_VARS.includes(it.target) ? 'price_shock' : VARIABLES.includes(it.target) ? 'macro_shock' : 'new_node';
        if (it.kind === 'new_node') it.target = 'new_industry';
        if (it.kind === 'price_shock' && GLOBAL_PRICES.includes(it.target)) it.town = 'both';
      }
      // deterministic coverage of strong cues the model missed
      const has = (k, tg) => items.some((i) => i.kind === k && (!tg || i.target === tg));
      const town1 = A.both ? 'both' : A.towns.length === 1 ? A.towns[0] : 'both';
      if (A.cues.includes('tariff')) {
        const imp = A.imposer || (items.find((i) => i.kind === 'tariff') || {}).town || 'US';
        const exporter = imp === 'US' ? 'CA' : 'US';
        let secs = A.allGoods ? [...new Set((D.io.toPartner[exporter] || []).map((r) => r[0]))] : A.sectors.filter((s) => s !== 'oil' || /\boil\b|\bcrude\b|\benergy\b/.test(A.norm));
        if (!secs.length) secs = items.filter((i) => i.kind === 'tariff').map((i) => i.target);
        const imposers = A.mutual ? ['US', 'CA'] : [imp];
        // tariffs are fully determined by the parse when it found the industries: rebuild them
        if (secs.length) {
          items = items.filter((i) => i.kind !== 'tariff' && !(i.kind === 'sector_shock' && secs.includes(i.target) && !A.cues.includes('sector')));
          for (const I of imposers) for (const s of secs) items.push({ kind: 'tariff', target: s, town: I, about: `${I} tariff on ${s}`, _parsed: true });
        }
      }
      if (A.cues.includes('automation')) {
        const secs = A.sectors.length ? A.sectors : items.filter((i) => i.kind === 'sector_shock').map((i) => i.target);
        for (const s of secs) if (!has('sector_shock', s)) items.push({ kind: 'sector_shock', target: s, town: town1, about: `automation in ${s}` });
        // automation must not come with separate unemployment/tax/equity events
        items = items.filter((i) => !(i.kind === 'macro_shock' && ['unemployment', 'taxes'].includes(i.target)) && !(i.kind === 'price_shock' && i.target === 'equities' && !A.cues.includes('equities')));
      }
      // a price event needs that price in the text (a war may move oil and stocks)
      items = items.filter((i) => !(i.kind === 'price_shock' && !A.cues.includes(i.target) && !(A.cues.includes('war') && ['oil', 'equities'].includes(i.target))));
      if (A.cues.includes('new_node') && !has('new_node')) items.push({ kind: 'new_node', target: 'new_industry', town: town1, about: A.text });
      for (const v of ['oil', 'metals', 'ag', 'fx', 'equities']) if (A.cues.includes(v) && !has('price_shock', v) && !(v === 'oil' && A.cues.includes('new_node'))) items.push({ kind: 'price_shock', target: v, town: GLOBAL_PRICES.includes(v) ? 'both' : town1, about: A.text });
      for (const v of ['policy_rate', 'bond_yield', 'inflation', 'unemployment', 'gov_spending', 'taxes', 'house_price_growth', 'pop_growth']) {
        if (A.cues.includes(v) && !has('macro_shock', v) && !A.cues.includes('automation') && !A.cues.includes('tariff')) items.push({ kind: 'macro_shock', target: v, town: town1, about: A.text });
      }
      if (A.cues.includes('gdp_growth') && !has('macro_shock', 'gdp_growth') && items.length === 0) items.push({ kind: 'macro_shock', target: 'gdp_growth', town: town1, about: A.text });
      // events the simulator derives itself: drop unless the text names them
      items = items.filter((i) => !(i.kind === 'macro_shock' && ['inflation', 'policy_rate', 'bond_yield', 'unemployment'].includes(i.target) && !A.cues.includes(i.target)));
      // an automation or tariff scenario has no separate "growth" events for the same industry
      // de-duplicate
      const seen = new Set();
      items = items.filter((i) => { const k = `${i.kind}|${i.target}|${i.town}`; if (seen.has(k)) return false; seen.add(k); return true; });
      return { title: out.title, items };
    }

    // ---- step 4: fill (one call per event; tariffs share one call per imposer)
    async function fill(item, A, ctx, T, complaint) {
      const kind = item.kind;
      const exs = retrieve(A, 3, kind).map((e) => e.items.filter((i) => i.kind === kind).map((i) => `Event: ${i.kind}/${i.target}/${i.town}: ${i.about}\nAnswer: ${JSON.stringify(i.fill)}`)).flat().slice(0, 3);
      const base = baselineAt(ctx.seed, validDate(A.start) ? A.start : ctx.current_start || PERIOD.first);
      const normal = kind === 'price_shock' ? `Normal path near the start: oil $${base.oil.toFixed(0)}/bbl, USD/CAD ${base.fx.toFixed(3)}. ` : kind === 'macro_shock' && item.target === 'policy_rate' ? `Current policy rates: Fed ${base.fed.toFixed(2)}%, BoC ${base.boc.toFixed(2)}%. ` : '';
      const user = `Examples:\n${exs.join('\n\n')}\n\nReading of the text (by a parser): ${hintLine(A, ctx)}\n${normal}\n### Full text\n${A.text}\n\n### Event to fill\n${kind}/${item.target}/${item.town}: ${item.about}${complaint ? `\n\n### Your previous answer was rejected\n${complaint}\nFix these problems.` : ''}`;
      const out = await llm.json({ system: FILL_GUIDE[kind] + '\n' + DATES_GUIDE + '\nWrite brief thinking first, then the fields.', user, schema: fillSchema(kind), temperature: 0.1, maxTokens: 600 });
      trace(T, complaint ? 'repair' : 'fill', { item: `${kind}/${item.target}/${item.town}`, out });
      return out;
    }

    function assemble(item, f, ctx) {
      const e = blank();
      e.kind = item.kind; e.town = item.town;
      e.start = validDate(f.start) ? f.start : ctx.current_start || PERIOD.first;
      e.months = Math.max(0, Math.round(num(f.months)));
      e.ramp = Math.max(1, Math.round(num(f.ramp, 1)));
      if (item.kind === 'price_shock' || item.kind === 'macro_shock') { e.variable = item.target; e.mode = f.mode || 'add'; e.value = num(f.value); }
      if (item.kind === 'sector_shock') { e.sector = item.target; e.value = num(f.value); e.jobs_pct = num(f.jobs_pct); e.reemploy_pct = num(f.reemploy_pct, 50); }
      if (item.kind === 'tariff') { e.sector = item.target; e.tariff_sectors = [item.target]; e.imposer = item.town === 'CA' ? 'CA' : 'US'; e.town = e.imposer; e.tariff_rate = num(f.tariff_rate); e.tariff_coverage_pct = 100; }
      if (item.kind === 'new_node') {
        const name = f.name || 'New industry';
        e.node = { key: name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 12) || 'node', name, short: (f.short || name).slice(0, 16), icon: f.icon || '🏗️', zone: f.zone || 'ind',
          gdp_share_pct: num(f.gdp_share_pct, 1), growth_pct: num(f.growth_pct, 3), jobs_share_pct: num(f.jobs_share_pct, 0.5), suppliers: f.suppliers || [], customers: f.customers || [] };
        e.ramp = Math.max(1, Math.round(num(f.ramp, 18)));
        if (e.town === 'both') e.town = 'US';
      }
      return e;
    }

    // ---- step 5: pin facts stated in the text
    function pin(events, A, ctx, notes) {
      const set = (e, k, v, why) => { if (e[k] !== v) { notes.push(`${e.kind}/${e.variable !== 'none' ? e.variable : e.sector}: ${k} ${JSON.stringify(e[k])} → ${JSON.stringify(v)} (${why})`); e[k] = v; } };
      const single = A.dates.length >= 1 && new Set(A.dates.map((d) => d.y)).size === 1;
      for (const e of events) {
        // dates and durations stated once apply to every event
        if (single && A.dates[0].explicitMonth && validDate(A.dates[0].s)) set(e, 'start', A.dates[0].s, 'date in text');
        else if (single && validDate(A.dates[0].s) && e.start.slice(0, 4) !== String(A.dates[0].y)) set(e, 'start', A.dates[0].s, 'year in text');
        if (!A.dates.length && !/\bnext year\b/.test(A.norm) && ctx.current_start && e.start !== ctx.current_start) set(e, 'start', ctx.current_start, 'no date in text');
        if (A.months !== null && e.kind !== 'new_node') set(e, 'months', A.months, 'duration in text');
        if (A.months === null && ['tariff'].includes(e.kind)) set(e, 'months', 0, 'no end given');
        if (A.months === null && e.kind === 'sector_shock' && e.jobs_pct) set(e, 'months', 0, 'automation is permanent');
        if (A.months === null && e.kind === 'macro_shock' && ['gov_spending', 'taxes', 'policy_rate'].includes(e.variable) && !/\bin (19|20)\d\d\b/.test(A.norm)) set(e, 'months', 0, 'no end given');
        if (e.kind === 'price_shock' && GLOBAL_PRICES.includes(e.variable)) set(e, 'town', 'both', 'global price');
        if (A.both && e.kind !== 'tariff' && e.kind !== 'new_node' && !(e.kind === 'price_shock' && GLOBAL_PRICES.includes(e.variable))) set(e, 'town', 'both', '"both" in text');
        else if (A.towns.length === 1 && !A.both && e.kind !== 'tariff' && !(e.kind === 'price_shock' && GLOBAL_PRICES.includes(e.variable))) set(e, 'town', A.towns[0], 'only country named');
      }
      // tariffs: direction, rate, coverage
      const pctNums = A.numbers.filter((n) => n.unit === '%');
      for (const e of events.filter((x) => x.kind === 'tariff')) {
        if (A.imposer && !A.mutual) set(e, 'imposer', A.imposer, 'tariff direction in text'), set(e, 'town', A.imposer, 'tariff direction in text');
        if (pctNums.length === 1) set(e, 'tariff_rate', pctNums[0].v, 'rate in text');
        const cov = A.allGoods ? 100 : (A.coverage[e.sector] || 100);
        set(e, 'tariff_coverage_pct', cov, A.allGoods ? 'all goods' : 'typical share of that industry\'s exports');
      }
      // automation
      if (!A.cues.includes('automation')) for (const e of events.filter((x) => x.kind === 'sector_shock' && x.jobs_pct)) set(e, 'jobs_pct', 0, 'not automation, so no jobs are removed directly');
      for (const e of events.filter((x) => x.kind === 'sector_shock' && A.cues.includes('automation'))) {
        if (A.jobsPct !== null) set(e, 'jobs_pct', A.jobsPct, 'share of jobs in text');
        if (A.reemploy !== null) set(e, 'reemploy_pct', A.reemploy, 're-employment in text');
        if (e.value < 0 || e.value > 4) set(e, 'value', clamp(e.value, 0, 3), 'automation productivity gain is modest');
      }
      // single number → the one event that takes it
      const takers = (pred) => events.filter(pred);
      const one = (arr) => (arr.length === 1 ? arr[0] : null);
      // prices
      for (const e of events.filter((x) => x.kind === 'price_shock')) {
        const base = baselineAt(ctx.seed, e.start);
        if (e.variable === 'oil' && one(takers((x) => x.kind === 'price_shock' && x.variable === 'oil'))) {
          if (A.fromTo) {
            const b = base.oil, far = Math.abs(b / A.fromTo.from - 1) > 0.15;
            if (far) { set(e, 'mode', 'multiply', 'from→to: keep the size of the move'); set(e, 'value', +(A.fromTo.to / A.fromTo.from).toFixed(3), 'from→to'); }
            else { set(e, 'mode', 'set', 'from→to near the normal price'); set(e, 'value', A.fromTo.to, 'from→to'); }
          } else if (A.toLevel && A.toLevel.unit === '$') { set(e, 'mode', 'set', 'price level in text'); set(e, 'value', A.toLevel.v, 'price level in text'); }
          else {
            const dollars = A.numbers.filter((n) => n.unit === '$');
            const p = A.numbers.filter((n) => n.unit === '%');
            if (dollars.length === 1) { set(e, 'mode', 'set', 'price in text'); set(e, 'value', dollars[0].v, 'price in text'); }
            else if (p.length === 1 && !events.some((x) => x !== e && x.kind !== 'price_shock')) { set(e, 'mode', 'multiply', '% move in text'); set(e, 'value', +(1 + (A.sign < 0 ? -1 : 1) * Math.abs(p[0].v) / 100).toFixed(3), '% move in text'); }
          }
        }
        if (e.variable === 'fx') {
          const lvl = A.toLevel && A.toLevel.unit === '' ? A.toLevel.v : (A.numbers.find((n) => n.unit === '' && n.v > 0.6 && n.v < 2.5) || {}).v;
          if (lvl) { set(e, 'mode', 'set', 'exchange rate in text'); set(e, 'value', lvl, 'exchange rate in text'); }
        }
        if (['equities', 'metals', 'ag'].includes(e.variable) && one(takers((x) => x.kind === 'price_shock' && x.variable === e.variable))) {
          const p = A.numbers.filter((n) => n.unit === '%');
          if (p.length === 1 && !events.some((x) => x !== e && x.kind === 'price_shock')) { set(e, 'mode', 'multiply', '% move in text'); set(e, 'value', +(1 + (A.sign < 0 ? -1 : 1) * Math.abs(p[0].v) / 100).toFixed(3), '% move in text'); }
          else if (A.double) { set(e, 'mode', 'multiply', 'doubles'); set(e, 'value', 2, 'doubles'); }
          if (e.mode === 'set' && e.variable !== 'fx') { set(e, 'mode', 'multiply', 'index prices use multiply'); set(e, 'value', 1, 'index prices use multiply'); }
        }
      }
      // macro shocks with exactly one number of a usable unit
      const macros = events.filter((x) => x.kind === 'macro_shock');
      if (macros.length === 1 && !events.some((x) => x.kind === 'price_shock' || x.kind === 'tariff' || x.kind === 'sector_shock')) {
        const e = macros[0];
        const pts = A.numbers.filter((n) => ['%', 'pt', 'gdp'].includes(n.unit));
        if (e.variable === 'policy_rate') {
          if (A.toLevel && A.toLevel.unit !== '$' && /\bto\b/.test(A.norm)) { set(e, 'mode', 'set', 'rate level in text'); set(e, 'value', A.toLevel.v, 'rate level in text'); }
          else if (pts.length === 1) { set(e, 'mode', 'add', 'rate change in text'); set(e, 'value', (A.sign < 0 ? -1 : 1) * Math.abs(pts[0].v), 'rate change in text'); }
        } else if (pts.length === 1) {
          set(e, 'mode', 'add', 'size in text');
          set(e, 'value', (A.sign < 0 ? -1 : 1) * Math.abs(pts[0].v), 'size in text');
        }
      }
      // sector growth shocks with one number in points
      const secs = events.filter((x) => x.kind === 'sector_shock' && !x.jobs_pct);
      if (secs.length === 1) {
        const pts = A.numbers.filter((n) => n.unit === 'pt' || n.unit === '%');
        if (pts.length === 1 && !events.some((x) => x !== secs[0] && x.kind !== 'sector_shock')) set(secs[0], 'value', (A.sign < 0 ? -1 : 1) * Math.abs(pts[0].v), 'size in text');
        else if (A.sign && Math.sign(secs[0].value) !== A.sign && secs[0].value !== 0) set(secs[0], 'value', -secs[0].value, 'direction in text');
      }
      // permanent sector growth shocks are structural: keep them modest
      for (const e of events.filter((x) => x.kind === 'sector_shock' && x.months === 0 && !x.jobs_pct && Math.abs(x.value) > 6)) set(e, 'value', clamp(e.value, -6, 6), 'permanent growth shocks stay within ±6 pp');
      return events;
    }

    // ---- step 6: verify (rules + dry run of the simulator)
    function verify(events, A, ctx) {
      const issues = new Map(); // event index -> [messages]
      const add = (i, msg) => { if (!issues.has(i)) issues.set(i, []); issues.get(i).push(msg); };
      events.forEach((e, i) => {
        if (!validDate(e.start)) add(i, `start "${e.start}" must be YYYY-MM between ${PERIOD.first} and ${PERIOD.last}`);
        if (e.kind === 'price_shock') {
          const b = baselineAt(ctx.seed, validDate(e.start) ? e.start : (ctx.current_start || PERIOD.first));
          if (e.variable === 'oil' && e.mode === 'set' && (e.value < 10 || e.value > 250)) add(i, `oil set to $${e.value} is not a plausible price`);
          if (e.mode === 'multiply' && (e.value <= 0.1 || e.value > 5)) add(i, `multiply factor ${e.value} is implausible (1.3 = +30%)`);
          if (e.variable === 'fx' && e.mode === 'set' && (e.value < 0.9 || e.value > 2.2)) add(i, `USD/CAD ${e.value} is implausible (normal ≈ ${b.fx.toFixed(2)})`);
          if (e.mode === 'add' && e.variable === 'oil' && Math.abs(e.value) > 150) add(i, 'oil add value too large');
        }
        if (e.kind === 'macro_shock') {
          if (e.variable === 'policy_rate' && e.mode === 'set' && (e.value < 0 || e.value > 15)) add(i, `policy rate ${e.value}% is implausible`);
          if (e.mode === 'add' && Math.abs(e.value) > 25) add(i, `change of ${e.value} points is implausible`);
          if (['gov_spending', 'taxes'].includes(e.variable) && Math.abs(e.value) > 10) add(i, `${e.value}% of GDP is implausible`);
          if (e.value === 0) add(i, 'value is 0, so the event does nothing');
        }
        if (e.kind === 'sector_shock') {
          if (e.jobs_pct === 0 && e.value === 0) add(i, 'both value and jobs_pct are 0, so the event does nothing');
          if (e.jobs_pct < -95 || e.jobs_pct > 50) add(i, `jobs_pct ${e.jobs_pct} is implausible`);
          if (Math.abs(e.value) > 80) add(i, `growth change ${e.value} pp is implausible`);
          if (e.reemploy_pct < 0 || e.reemploy_pct > 100) add(i, 'reemploy_pct must be 0-100');
        }
        if (e.kind === 'tariff') {
          if (!(e.tariff_rate > 0 && e.tariff_rate <= 200)) add(i, `tariff_rate ${e.tariff_rate} must be between 0 and 200`);
          if (A.imposer && !A.mutual && e.imposer !== A.imposer) add(i, `the text says the tariff is imposed by ${A.imposer}`);
        }
        if (e.kind === 'new_node') {
          const n = e.node || {};
          if (!(n.gdp_share_pct > 0.05 && n.gdp_share_pct <= 6)) add(i, `gdp_share_pct ${n.gdp_share_pct} should be 0.1-6`);
          if (!(n.jobs_share_pct >= 0 && n.jobs_share_pct <= 10)) add(i, `jobs_share_pct ${n.jobs_share_pct} should be 0-10`);
        }
      });
      // dry run: does each event move the economy, and by a believable amount?
      const dry = dryRun(events, ctx);
      events.forEach((e, i) => {
        const r = dry.single[i];
        if (r && r.zero && e.kind !== 'new_node') add(i, 'in a test run this event changed nothing');
      });
      const big = A.cues.includes('war') || A.cues.includes('pandemic') || /\bdepression\b|\bcollapse\b|\bcatastroph/.test(A.norm);
      if (Math.abs(dry.all.gdp) > (big ? 30 : 15)) issues.set(-1, [`together the events move real GDP by ${dry.all.gdp.toFixed(1)}% vs baseline, which is too large for this text`]);
      if (dry.all.u > (A.cues.includes('automation') ? 20 : 10)) issues.set(-2, [`together the events raise unemployment by ${dry.all.u.toFixed(1)} points, which is too large`]);
      return { issues, dry };
    }

    function runWith(evts, seed) { const s = new Sim(seed || 2021, evts); while (!s.done) s.stepMonth(); return s; }
    function dryRun(events, ctx) {
      usePeriod(ctx);
      const seed = ctx.seed || 2021;
      const b = runWith([], seed);
      const peak = (s) => {
        let gdp = 0, u = 0, infl = 0, at = 0;
        for (const c of ['US', 'CA']) {
          const A = s.T[c].hist, B = b.T[c].hist;
          for (let k = 0; k < A.real.length; k++) {
            const g = (A.real[k] / B.real[k] - 1) * 100; if (Math.abs(g) > Math.abs(gdp)) { gdp = g; at = k; }
            u = Math.max(u, A.u[k] - B.u[k]); if (Math.abs(A.infl[k] - B.infl[k]) > Math.abs(infl)) infl = A.infl[k] - B.infl[k];
          }
        }
        return { gdp, u, infl, at };
      };
      const all = peak(runWith(events, seed));
      // largest relative change in any recorded series (some shocks, e.g. house prices or bond yields, move
      // wealth, yields or debt without moving GDP, unemployment or inflation)
      const anyMove = (s) => {
        let mx = 0;
        const cmp = (A, B) => { for (const k of Object.keys(A)) if (Array.isArray(A[k]) && Array.isArray(B[k])) for (let j = 0; j < A[k].length; j++) { const d = Math.abs(A[k][j] - B[k][j]) / Math.max(1e-9, Math.abs(B[k][j]), 1e-3); if (d > mx) mx = d; } };
        for (const c of ['US', 'CA']) cmp(s.T[c].hist, b.T[c].hist);
        cmp(s.G.hist, b.G.hist);
        return mx;
      };
      const single = events.map((e) => {
        const s = runWith([e], seed);
        const p = peak(s);
        return { ...p, zero: anyMove(s) < 1e-4 };
      });
      return { all, single, label: (k) => (Sim && global.EcoEngine ? global.EcoEngine.label(k) : `month ${k}`) };
    }

    function clampAll(events) {
      for (const e of events) {
        if (e.kind === 'price_shock') { if (e.mode === 'multiply') e.value = clamp(e.value, 0.2, 4); if (e.variable === 'oil' && e.mode === 'set') e.value = clamp(e.value, 10, 250); if (e.variable === 'fx' && e.mode === 'set') e.value = clamp(e.value, 0.9, 2.2); }
        if (e.kind === 'macro_shock') { if (e.mode === 'add') e.value = clamp(e.value, -15, 15); if (e.variable === 'policy_rate' && e.mode === 'set') e.value = clamp(e.value, 0, 15); }
        if (e.kind === 'sector_shock') { e.jobs_pct = clamp(e.jobs_pct, -95, 50); e.value = clamp(e.value, -60, 60); e.reemploy_pct = clamp(e.reemploy_pct, 0, 100); }
        if (e.kind === 'tariff') e.tariff_rate = clamp(e.tariff_rate, 1, 200);
        if (e.kind === 'new_node' && e.node) { e.node.gdp_share_pct = clamp(e.node.gdp_share_pct, 0.1, 6); e.node.jobs_share_pct = clamp(e.node.jobs_share_pct, 0, 10); }
        if (!validDate(e.start)) e.start = (curCtx && curCtx.current_start) || PERIOD.first;
      }
      return events;
    }

    function labelOf(e) {
      const when = e.start;
      if (e.kind === 'tariff') return `${e.imposer} ${fmtNum(e.tariff_rate)}% tariff on ${e.sector} (${when})`;
      if (e.kind === 'new_node') return `New ${e.node.name} in ${e.town} (${when})`;
      if (e.kind === 'sector_shock') return e.jobs_pct ? `Automation: ${e.sector} jobs ${fmtNum(e.jobs_pct)}% (${e.town})` : `${SECTOR_NAMES[e.sector]} ${e.value > 0 ? '+' : ''}${fmtNum(e.value)} pp (${e.town})`;
      const v = e.mode === 'set' ? `→ ${fmtNum(e.value)}` : e.mode === 'multiply' ? `×${fmtNum(e.value)}` : `${e.value > 0 ? '+' : ''}${fmtNum(e.value)}`;
      return `${VAR_NAMES[e.variable]} ${v}${e.town !== 'both' ? ' (' + e.town + ')' : ''}`;
    }

    function describe(e) {
      const dur = e.months ? `for ${e.months} months` : 'permanently';
      const where = e.town === 'both' ? 'both towns' : e.town === 'US' ? 'Liberty Falls' : 'Maple Ridge';
      if (e.kind === 'tariff') return `${e.imposer === 'US' ? 'The US' : 'Canada'} charges a ${fmtNum(e.tariff_rate)}% tariff on ${SECTOR_NAMES[e.sector]} imports from ${e.imposer === 'US' ? 'Canada' : 'the US'} from ${e.start} ${dur}, covering ${fmtNum(e.tariff_coverage_pct)}% of that trade`;
      if (e.kind === 'new_node') return `A new ${e.node.name} is built in ${where} from ${e.start}, ramping up over ${e.ramp} months to ${fmtNum(e.node.gdp_share_pct)}% of GDP`;
      if (e.kind === 'sector_shock') return e.jobs_pct ? `Automation removes ${fmtNum(-e.jobs_pct)}% of ${SECTOR_NAMES[e.sector]} jobs in ${where} from ${e.start}; ${fmtNum(e.reemploy_pct)}% of those workers eventually find new jobs (assumed productivity gain ${fmtNum(e.value)} pp)` : `${SECTOR_NAMES[e.sector]} growth changes by ${e.value > 0 ? '+' : ''}${fmtNum(e.value)} pp a year in ${where} from ${e.start} ${dur}`;
      const what = VAR_NAMES[e.variable];
      if (e.mode === 'set') return `${what} goes to ${fmtNum(e.value)}${e.variable === 'oil' ? ' $/bbl' : e.variable === 'policy_rate' ? '%' : ''} from ${e.start} ${dur}`;
      if (e.mode === 'multiply') return `${what} moves ${e.value >= 1 ? '+' : ''}${fmtNum((e.value - 1) * 100)}% from its normal path from ${e.start} ${dur}`;
      return `${what} ${e.value >= 0 ? '+' : ''}${fmtNum(e.value)}${['gov_spending', 'taxes'].includes(e.variable) ? '% of GDP' : ' pp'} in ${where} from ${e.start} ${dur}`;
    }

    // ---- the full pipeline
    async function interpret(text, ctx = {}) {
      const T = [];
      ctx = { seed: 2021, current_start: `${D.TP || 2026}-01`, ...ctx };
      curCtx = ctx; usePeriod(ctx);
      const A = analyze(text, ctx);
      trace(T, 'analyze', { start: A.start, months: A.months, cues: A.cues, sectors: A.sectors, towns: A.towns, imposer: A.imposer, numbers: A.numbers.map((n) => n.raw), fromTo: A.fromTo, jobsPct: A.jobsPct, reemploy: A.reemploy });
      const { title, items } = await route(A, ctx, T);
      if (!items.length) return { plan: { title: title || 'Unrecognized scenario', interpretation: 'No simulator events could be identified in this text.', events: [] }, trace: T };
      // tariffs: one fill per imposer (rate, start, months), copied to each industry
      const fills = [];
      const tariffGroups = {};
      for (const it of items) {
        if (it.kind === 'tariff') { (tariffGroups[it.town] = tariffGroups[it.town] || []).push(it); continue; }
        fills.push({ items: [it], f: await fill(it, A, ctx, T) });
      }
      for (const [imp, group] of Object.entries(tariffGroups)) {
        const f = await fill({ ...group[0], about: `${imp} tariff on imports of ${group.map((g) => g.target).join(', ')} from ${imp === 'US' ? 'Canada' : 'the US'}` }, A, ctx, T);
        fills.push({ items: group, f });
      }
      let events = [];
      for (const { items: its, f } of fills) for (const it of its) events.push(assemble(it, f, ctx));
      const notes = [];
      pin(events, A, ctx, notes);
      trace(T, 'pin', { notes });
      // verify → repair once → clamp
      let { issues, dry } = verify(events, A, ctx);
      trace(T, 'verify', { issues: [...issues.entries()], gdp: dry.all.gdp, u: dry.all.u });
      if (issues.size) {
        for (const [i, msgs] of issues) {
          if (i < 0) continue;
          const e = events[i];
          const item = { kind: e.kind, target: e.kind === 'tariff' || e.kind === 'sector_shock' ? e.sector : e.kind === 'new_node' ? 'new_industry' : e.variable, town: e.kind === 'tariff' ? e.imposer : e.town, about: describe(e) };
          const f = await fill(item, A, ctx, T, `${JSON.stringify(e)}\nProblems: ${msgs.join('; ')}`);
          events[i] = assemble(item, f, ctx);
          if (e.kind === 'tariff') events[i].tariff_coverage_pct = e.tariff_coverage_pct;
        }
        pin(events, A, ctx, notes);
        const again = verify(events, A, ctx);
        // events that still change nothing are dropped; global problems are fixed by clamping
        events = events.filter((e, i) => !(again.issues.get(i) || []).some((m) => /changed nothing|does nothing/.test(m)));
        dry = again.dry;
        trace(T, 'reverify', { issues: [...again.issues.entries()] });
      }
      clampAll(events);
      events.forEach((e) => { e.label = labelOf(e); });
      const finalDry = dryRun(events, ctx);
      const assumptions = notes.filter((n) => /typical share|modest|±6|global price/.test(n));
      const interpretation = events.map(describe).join('. ') + '. ' +
        (events.length ? `The simulator works out the knock-on effects itself (prices, interest rates, jobs, trade, taxes). In a test run the biggest real-GDP effect was ${finalDry.all.gdp >= 0 ? '+' : ''}${finalDry.all.gdp.toFixed(1)}% versus no scenario.` : '') +
        (assumptions.length ? ` Assumptions: ${[...new Set(assumptions.map((a) => a.replace(/^.*\((.*)\)$/, '$1')))].join('; ')}.` : '');
      const plan = { title: (title || '').trim() || events.map((e) => e.label).join(' · '), interpretation, events };
      trace(T, 'done', { events: events.length });
      return { plan, trace: T };
    }

    // the original single-call method, kept as the comparison baseline for eval/
    async function oneshot(text, ctx = {}) {
      const out = await llm.json({ system: prompts.SYSTEM + '\nReply with JSON only, matching the schema.', user: `Simulation context:\n${JSON.stringify(ctx)}\n\nScenario request:\n${String(text).slice(0, 2000)}`, schema: planSchema, temperature: 0.2, maxTokens: 3000 });
      if (!out || !Array.isArray(out.events)) throw new Error('could not parse a scenario');
      return { plan: prompts.finishPlan(out), trace: [] };
    }

    return { interpret, oneshot, analyze: (t, c) => analyze(t, c || {}), dryRun, verify };
  }

  // ================================================================ end-of-run report
  const r1 = (v, d = 1) => +Number(v).toFixed(d);
  const sg = (v, d = 1) => (v > 0 ? '+' : '') + r1(v, d);

  // Facts of one finished run (moved here from js/app.js so the app, the server and eval/ build identical facts).
  function buildFacts({ sim, base, scenarios, D, label }) {
    const m = sim.m;
    const annual = (S) => S.annual.map((r) => {
      const t = (x, cur) => ({ gdp_bn: r1(x.gdp / 1e9, 2), currency: cur, real_growth_pct: r1(x.realG), nominal_growth_pct: r1(x.nomG), cpi_pct: r1(x.infl), unemployment_pct: r1(x.u, 2),
        policy_rate_pct: r1(x.policy, 2), bond_10y_pct: r1(x.y10, 2), tax_revenue_bn: r1(x.rev / 1e9, 2), budget_balance_pct_gdp: r1(x.bal, 1), debt_pct_gdp: r1(x.debt, 1),
        stock_index: Math.round(x.eq), avg_home_price: Math.round(x.home), population: Math.round(x.pop), gdp_per_capita_usd: Math.round(x.gdpPcUsd) });
      return { year: r.year, wti_avg: r1(r.wti), usdcad: r1(r.fx, 3), US: t(r.US, 'USD'), CA: t(r.CA, 'CAD') };
    });
    const news = sim.events.filter((e) => !/in review/.test(e.text)).slice(-70)
      .map((e) => ({ date: e.label, town: e.town, type: e.user ? 'USER_SCENARIO' : e.proj ? 'projected' : 'historical', text: e.text.slice(0, 180) }));
    const end = (T) => ({ real_gdp_10y_pct: r1((T.hist.real[m] / T.hist.real[0] - 1) * 100), real_gdp_per_person_10y_pct: r1((T.hist.real[m] / T.hist.pop[m]) / (T.hist.real[0] / T.hist.pop[0]) * 100 - 100),
      price_level_10y_pct: r1((T.cpi - 1) * 100), stock_total_return_pct: Math.round(T.eqTR - 100), bond_total_return_pct: Math.round(T.bondTR - 100),
      home_prices_10y_pct: Math.round((T.hpi - 1) * 100), unemployment_end_pct: r1(T.hist.u[m], 2), debt_pct_gdp_end: r1(T.hist.debt[m], 1) });
    const facts = {
      seed: sim.seed, period: label(0) + ' – ' + label(m), history_until: label(D.HIST_MONTHS - 1),
      towns: { US: 'Liberty Falls (U.S. at 1/1000)', CA: 'Maple Ridge (Canada at 1/1000)' },
      decade_totals: { US: end(sim.T.US), CA: end(sim.T.CA) },
      annual: annual(sim), newsfeed: news,
      oil_range: { min: r1(Math.min(...sim.G.hist.wti)), max: r1(Math.max(...sim.G.hist.wti)), max_date: label(sim.G.hist.wti.indexOf(Math.max(...sim.G.hist.wti))) },
    };
    if (scenarios && scenarios.length && base) {
      facts.user_scenarios = scenarios.map((sc) => ({ prompt: sc.prompt, title: sc.plan.title, interpretation: sc.plan.interpretation,
        events: sc.plan.events.map((e) => ({ kind: e.kind, label: e.label, town: e.town, start: e.start, months: e.months || 'permanent', variable: e.variable, mode: e.mode, value: e.value, sector: e.sector, jobs_pct: e.jobs_pct, tariff_sectors: e.tariff_sectors, tariff_rate: e.tariff_rate, node: e.node && { name: e.node.name, gdp_share_pct: e.node.gdp_share_pct } })) }));
      facts.baseline_annual_without_scenarios = annual(base);
      facts.baseline_decade_totals = { US: end(base.T.US), CA: end(base.T.CA) };
      const devs = {};
      const track = (name, a, b, kind) => {
        let best = 0, at = 0;
        for (let k = 0; k <= m; k++) { const d = kind === 'pct' ? (a[k] / b[k] - 1) * 100 : a[k] - b[k]; if (Math.abs(d) > Math.abs(best)) { best = d; at = k; } }
        const endD = kind === 'pct' ? (a[m] / b[m] - 1) * 100 : a[m] - b[m];
        devs[name] = { unit: kind === 'pct' ? '% vs baseline' : kind === '$' ? 'US$ vs baseline' : 'pp vs baseline', peak: r1(best, 2), peak_date: label(at), scenario_at_peak: r1(a[at], 2), baseline_at_peak: r1(b[at], 2), at_end: r1(endD, 2) };
      };
      for (const c of ['US', 'CA']) {
        const A = sim.T[c].hist, B = base.T[c].hist;
        track(c + '_real_gdp', A.real, B.real, 'pct'); track(c + '_unemployment', A.u, B.u, 'pp'); track(c + '_inflation', A.infl, B.infl, 'pp');
        track(c + '_policy_rate', A.policy, B.policy, 'pp'); track(c + '_tax_revenue', A.rev, B.rev, 'pct');
        track(c + '_workers_total_wages', A.wageBill, B.wageBill, 'pct'); track(c + '_corporate_profits', A.profits, B.profits, 'pct'); track(c + '_consumer_spending', A.C, B.C, 'pct');
        track(c + '_taxes_on_wages', A.laborTax, B.laborTax, 'pct'); track(c + '_corporate_tax', A.corpTax, B.corpTax, 'pct'); track(c + '_stocks', A.eq, B.eq, 'pct'); track(c + '_debt_pct_gdp', A.debt, B.debt, 'pp');
      }
      track('WTI_oil', sim.G.hist.wti, base.G.hist.wti, '$'); track('USDCAD', sim.G.hist.fx, base.G.hist.fx, 'pct');
      facts.biggest_deviations_from_baseline = devs;
      const newNodes = ['US', 'CA'].flatMap((c) => sim.T[c].sectors.filter((x) => x.user).map((x) => ({ town: c, name: x.name, gdp_share_pct: r1(x.nominal / sim.T[c].N * 100, 2), jobs: Math.round(x.emp) })));
      if (newNodes.length) facts.new_buildings_at_end = newNodes;
      const auto = ['US', 'CA'].filter((c) => sim.autoShift[c] > 0.0001).map((c) => ({ town: c, gdp_share_moved_from_wages_to_profits_pct: r1(sim.autoShift[c] * 100, 2),
        automation_profits_bn: r1(sim.T[c].autoProfit / 1e9, 3), of_which_retained_or_buybacks_bn: r1(sim.T[c].autoRetained / 1e9, 3), left_labour_force_pct_of_pop: r1(((sim.jobsLeft && sim.jobsLeft[c]) || 0), 2), long_term_jobless_pp: r1(sim.jobsState ? sim.jobsState[c].perm : 0, 2), effective_tax_rate_on_them_pct: D.towns[c].autoTaxEff * 100, payroll_and_income_tax_rate_on_wages_pct: r1((D.towns[c].tax.pit + D.towns[c].tax.payroll) * 100, 1) }));
      if (auto.length) facts.automation_income_shift = auto;
    }
    return facts;
  }

  const DEV_NAMES = { real_gdp: 'real GDP', unemployment: 'unemployment', inflation: 'inflation', policy_rate: 'central-bank rate', tax_revenue: 'tax revenue', workers_total_wages: 'total wages',
    corporate_profits: 'company profits', consumer_spending: 'consumer spending', taxes_on_wages: 'taxes on wages', corporate_tax: 'corporate tax', stocks: 'stock prices', debt_pct_gdp: 'debt (% of GDP)' };
  const town = (c) => (c === 'US' ? 'Liberty Falls (US)' : 'Maple Ridge (Canada)');

  // Deterministic talking points per section. The model only turns these into prose; every number it may use is here.
  function reportSections(f) {
    const U = f.decade_totals.US, C = f.decade_totals.CA;
    const S = [];
    const leadUS = U.real_gdp_per_person_10y_pct >= C.real_gdp_per_person_10y_pct;
    const defining = f.newsfeed.filter((e) => e.type === 'USER_SCENARIO').concat(f.newsfeed.filter((e) => e.type === 'projected'), f.newsfeed.filter((e) => e.type === 'historical')).slice(0, 3);
    S.push({ id: 'headline', heading: null, ask: 'Write a 2-sentence headline verdict: who came out ahead on living standards, and what defined the period.',
      facts: [
        `Period: ${f.period}. Liberty Falls is the U.S. economy at 1/1000 scale; Maple Ridge is Canada at 1/1000 scale.`,
        `Real GDP per person over the period: Liberty Falls ${sg(U.real_gdp_per_person_10y_pct)}%, Maple Ridge ${sg(C.real_gdp_per_person_10y_pct)}%, so ${leadUS ? 'Liberty Falls' : 'Maple Ridge'} came out ahead.`,
        `Total real GDP: Liberty Falls ${sg(U.real_gdp_10y_pct)}%, Maple Ridge ${sg(C.real_gdp_10y_pct)}%.`,
        `Oil peaked at $${f.oil_range.max} a barrel in ${f.oil_range.max_date}.`,
        ...defining.map((e) => `${e.date}${e.type === 'USER_SCENARIO' ? ' (the user\'s scenario)' : ''}: ${e.text}`),
      ] });
    const years = f.annual.map((r) => r.year);
    // two sections for the history and two for the projection (one each when short)
    const firstProj = +String(f.history_until).slice(-4) + 1;
    const halves = (a, b) => (b < a ? [] : b - a < 2 ? [[a, b]] : [[a, a + Math.floor((b - a + 1) / 2) - 1], [a + Math.floor((b - a + 1) / 2), b]]);
    const periods = [...halves(Math.min(...years), Math.min(firstProj - 1, Math.max(...years))), ...halves(firstProj, Math.max(...years))];
    for (const [a, b] of periods) {
      const rows = f.annual.filter((r) => r.year >= a && r.year <= b);
      const yr = (d) => +String(d).slice(-4);
      const news = f.newsfeed.filter((e) => yr(e.date) >= a && yr(e.date) <= b).slice(0, 6);
      S.push({ id: `p${a}`, heading: `${a === b ? a : `${a}–${b}`}: ${a >= firstProj ? 'projection' : 'history'}`, ask: `Write 3-4 sentences on what happened in ${a}–${b} and why. Link the numbers to the news items, quoting dates. Explain one mechanism (e.g. oil → inflation → interest rates).`,
        facts: [
          ...rows.map((r) => `${r.year}: Liberty Falls real growth ${sg(r.US.real_growth_pct)}%, inflation ${r.US.cpi_pct}%, unemployment ${r1(r.US.unemployment_pct, 1)}%, Fed rate ${r.US.policy_rate_pct}%; Maple Ridge real growth ${sg(r.CA.real_growth_pct)}%, inflation ${r.CA.cpi_pct}%, unemployment ${r1(r.CA.unemployment_pct, 1)}%, Bank of Canada rate ${r.CA.policy_rate_pct}%; oil averaged $${r.wti_avg}; USD/CAD ${r.usdcad}.`),
          ...(news.length ? news.map((e) => `News ${e.date}${e.type === 'USER_SCENARIO' ? ' (user scenario)' : ''}: ${e.text}`) : ['No major news in these years.']),
        ] });
    }
    if (f.user_scenarios) {
      const d = f.biggest_deviations_from_baseline || {};
      const lines = [];
      for (const [k, v] of Object.entries(d)) {
        const pp = v.unit.startsWith('pp'), usd = v.unit.startsWith('US$');
        if (Math.abs(v.peak) < (pp ? 0.05 : usd ? 0.5 : 0.1)) continue;
        const [c, ...rest] = k.split('_'); const key = rest.join('_');
        const what = k === 'WTI_oil' ? 'oil price' : k === 'USDCAD' ? 'USD/CAD' : `${c === 'US' ? 'Liberty Falls' : 'Maple Ridge'} ${DEV_NAMES[key] || key}`;
        const unit = pp ? ' percentage points' : usd ? ' dollars a barrel' : '%';
        lines.push({ w: Math.abs(v.peak) * (pp ? 3 : 1), s: `${what}: biggest gap from the no-scenario baseline ${sg(v.peak, 2)}${unit} in ${v.peak_date} (${r1(v.scenario_at_peak, 2)} with the scenario vs ${r1(v.baseline_at_peak, 2)} without); gap at the end ${sg(v.at_end, 2)}${unit}.` });
      }
      lines.sort((x, y) => y.w - x.w);
      const auto = (f.automation_income_shift || []).map((a) => `${town(a.town)}: automation moved ${a.gdp_share_moved_from_wages_to_profits_pct}% of GDP from wages to company profits; ${a.left_labour_force_pct_of_pop}% of the population left the labour force; profits taxed at ${a.effective_tax_rate_on_them_pct}% vs ${a.payroll_and_income_tax_rate_on_wages_pct}% on wages.`);
      S.push({ id: 'scenarios', heading: 'What your scenarios changed', ask: 'Write 3-5 sentences on what the user\'s scenarios changed compared with the no-scenario baseline: the biggest effects, when they peaked, and how the two towns differed. Say plainly when an effect was small.',
        facts: [
          ...f.user_scenarios.map((s) => `Scenario "${s.title}": ${s.interpretation.split('. The simulator')[0]}.`),
          ...(lines.length ? lines.slice(0, 9).map((l) => l.s) : ['The scenarios changed the main numbers by very little.']),
          ...auto,
          ...(f.new_buildings_at_end || []).map((n) => `New ${n.name} in ${town(n.town)}: ${n.gdp_share_pct}% of GDP and ${n.jobs} jobs at the end.`),
        ] });
    }
    // scorecard and closing line: no model needed
    const better = (a, b, low) => (low ? (a <= b ? 'Liberty Falls' : 'Maple Ridge') : (a >= b ? 'Liberty Falls' : 'Maple Ridge'));
    const score = [
      `- **Living standards:** real GDP per person ${sg(U.real_gdp_per_person_10y_pct)}% in Liberty Falls vs ${sg(C.real_gdp_per_person_10y_pct)}% in Maple Ridge (edge: ${better(U.real_gdp_per_person_10y_pct, C.real_gdp_per_person_10y_pct)}).`,
      `- **Prices:** the price level rose ${U.price_level_10y_pct}% vs ${C.price_level_10y_pct}%.`,
      `- **Savers:** stocks returned ${U.stock_total_return_pct}% (S&P 500) vs ${C.stock_total_return_pct}% (TSX); bonds ${U.bond_total_return_pct}% vs ${C.bond_total_return_pct}%.`,
      `- **Homes:** prices ${sg(U.home_prices_10y_pct, 0)}% vs ${sg(C.home_prices_10y_pct, 0)}%.`,
      `- **Jobs and debt at the end:** unemployment ${U.unemployment_end_pct}% vs ${C.unemployment_end_pct}%; public debt ${U.debt_pct_gdp_end}% vs ${C.debt_pct_gdp_end}% of GDP.`,
    ];
    const ideas = ['a 25% US tariff on Canadian autos from 2027', 'AI automation removing 30% of office jobs from 2028', 'a war that sends oil to $130 for a year', 'a new data center hub in Liberty Falls', 'the Bank of Canada cutting rates to 1%'];
    const idea = ideas[(f.seed || 0) % ideas.length];
    return { sections: S, scorecard: score.join('\n'), closing: `_Try next: ${idea}._` };
  }

  // ---- grounding checks for generated prose
  const NUM_RE = /(?<![\w.])-?\d[\d,]*(?:\.\d+)?/g;
  function numbersIn(s) { return (String(s).match(NUM_RE) || []).map((x) => +x.replace(/,/g, '')).filter((x) => Number.isFinite(x)); }
  function supported(x, allowed) {
    const a = Math.abs(x);
    if (Number.isInteger(x) && x >= 2019 && x <= 2031) return true;
    for (const y of allowed) {
      const b = Math.abs(y);
      if (Math.abs(a - b) < 1e-9 || Math.abs(a - +b.toFixed(1)) < 1e-9 || Math.abs(a - Math.round(b)) < 1e-9 || Math.abs(a - +b.toFixed(2)) < 1e-9) return true;
      if (b >= 1000 && Math.abs(a - b) / b < 0.01) return true; // "about 6,800"
    }
    return false;
  }
  const EVENT_WORDS = ['war', 'pandemic', 'recession', 'invasion', 'crash', 'bubble', 'election', 'strike', 'hurricane', 'earthquake', 'default', 'bailout', 'lockdown', 'tariff', 'sanction', 'shutdown', 'collapse', 'crisis', 'conflict', 'attack', 'embargo', 'drought', 'wildfire', 'automation', 'stimulus', 'depression', 'boom'];
  function checkProse(text, factsText) {
    const allowed = numbersIn(factsText);
    const badNums = [...new Set(numbersIn(text).filter((x) => !supported(x, allowed)))];
    const ft = factsText.toLowerCase(), tt = text.toLowerCase();
    const badEvents = EVENT_WORDS.filter((w) => new RegExp(`\\b${w}`).test(tt) && !new RegExp(`\\b${w}`).test(ft));
    return { ok: !badNums.length && !badEvents.length, badNums, badEvents };
  }

  const SECTION_SYSTEM = `You are the economics correspondent for EcoSim, a simulator of two towns: Liberty Falls (the U.S. at 1/1000 scale) and Maple Ridge (Canada at 1/1000 scale).
Write one section of an end-of-run report in plain, vivid but precise English.
Use ONLY the facts given. Every number you write must appear in the facts (you may round it). Do not invent events, causes or numbers. No headings, no lists, no title: just the paragraph.`;

  function attachReport(h, llm) {
    // section-by-section writer with grounding checks, one repair, and a deterministic fallback
    h.report = async function report(facts, onText, opts = {}) {
      const plan = reportSections(facts);
      const stats = { sections: 0, repaired: 0, fallback: 0 };
      let out = '';
      const emit = (s) => { out += s; if (onText) onText(s); };
      for (const sec of plan.sections) {
        if (sec.heading) emit(`${out ? '\n\n' : ''}### ${sec.heading}\n\n`);
        const factsText = sec.facts.map((x) => '- ' + x).join('\n');
        const user = `### Facts\n${factsText}\n\n### Task\n${sec.ask}`;
        let text = (await llm.text({ system: SECTION_SYSTEM, user, temperature: 0.4, maxTokens: 320 })).trim();
        let chk = checkProse(text, factsText);
        stats.sections++;
        if (!chk.ok) {
          stats.repaired++;
          const why = [chk.badNums.length ? `These numbers are not in the facts: ${chk.badNums.join(', ')}.` : '', chk.badEvents.length ? `These events are not in the facts: ${chk.badEvents.join(', ')}.` : ''].join(' ');
          text = (await llm.text({ system: SECTION_SYSTEM, user: `${user}\n\n### Your previous draft was rejected\n${text}\n\n${why} Rewrite it using only the facts.`, temperature: 0.2, maxTokens: 320 })).trim();
          chk = checkProse(text, factsText);
          if (!chk.ok) { stats.fallback++; text = sec.facts.filter((x) => !/^Period:/.test(x)).map((x) => '- ' + x).join('\n'); }
        }
        emit((sec.heading || !out ? '' : '\n\n') + text);
        if (opts.onSection) opts.onSection(sec.id, chk);
      }
      emit(`\n\n### The scorecard\n\n${plan.scorecard}\n\n${plan.closing}`);
      return { text: out, stats };
    };
    // the original single-call report, kept as the comparison baseline for eval/
    h.reportOneshot = async function reportOneshot(facts, onText, prompts) {
      const text = await llm.text({ system: prompts.REPORT_SYSTEM, user: `Facts of this run:\n${JSON.stringify(facts)}`, temperature: 0.5, maxTokens: 1500, onToken: onText });
      return { text, stats: {} };
    };
    return h;
  }

  const api = { createHarness: (o) => attachReport(createHarness(o), o.llm), analyze, buildFacts, reportSections, checkProse, numbersIn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.EcoHarness = api;
})(typeof window !== 'undefined' ? window : globalThis);
