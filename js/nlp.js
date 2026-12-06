/* Offline fallback: a small rule-based parser used when the AI-backed /api/interpret
 * endpoint is unavailable (e.g. index.html opened directly). Handles common scenario shapes. */
(function (global) {
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const WORDNUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, nine: 9, twelve: 12, eighteen: 18, half: 0.5 };
  const blank = () => ({ kind: 'macro_shock', label: '', town: 'both', start: '', months: 0, ramp: 1, variable: 'none', mode: 'none', value: 0,
    sector: 'none', jobs_pct: 0, reemploy_pct: 0, tariff_sectors: [], tariff_rate: 0, tariff_coverage_pct: 0, imposer: 'none', node: null });

  function parse(text, ctx) {
    const t = ' ' + text.toLowerCase().replace(/u\.s\.a?\.?/g, 'us').replace(/united states|america(n)?/g, 'us') + ' ';
    const events = [];
    // when
    let start = ctx.currentStart;
    const ym = /(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(20[23]\d)/.exec(t);
    if (ym) start = `${ym[2]}-${String(ym[1] ? MONTHS[ym[1]] : 1).padStart(2, '0')}`;
    // how long
    let months = 0;
    const dur = /(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|nine|twelve|eighteen|half)\s*(?:-|\s)?\s*(year|month)/.exec(t);
    if (dur) { const n = isNaN(dur[1]) ? WORDNUM[dur[1]] : Number(dur[1]); months = Math.round(dur[2] === 'year' ? n * 12 : n); }
    const mentionsCA = /canad|maple/.test(t), mentionsUS = /\bus\b|liberty|fed\b/.test(t);
    const town = mentionsCA && !mentionsUS ? 'CA' : mentionsUS && !mentionsCA ? 'US' : 'both';
    const pctNum = (re) => { const m = re.exec(t); return m ? Number(m[1]) : null; };
    const war = /\bwar\b|invad|invasion|conflict|attack|blockade/.test(t);

    // ---- oil ----
    if (/\boil\b|crude|petrol|gasoline/.test(t) && !/tariff/.test(t)) {
      const ev = { ...blank(), kind: 'price_shock', variable: 'oil', town: 'both', start, months: months || (war ? 12 : 6), ramp: 2 };
      const fromTo = /from\s*\$?(\d+(?:\.\d+)?)\s*(?:\$|dollars?)?\s*to\s*\$?(\d+(?:\.\d+)?)/.exec(t);
      const toOnly = /(?:to|at|hits?|reach(?:es)?)\s*\$(\d+(?:\.\d+)?)|(?:to|at)\s*(\d+(?:\.\d+)?)\s*(?:\$|dollars|usd)/.exec(t);
      const pct = pctNum(/(\d+(?:\.\d+)?)\s*%/);
      if (fromTo) { ev.mode = 'multiply'; ev.value = Number(fromTo[2]) / Number(fromTo[1]); ev.label = `Oil ×${ev.value.toFixed(2)} ($${fromTo[1]}→$${fromTo[2]} move)`; }
      else if (toOnly) { ev.mode = 'set'; ev.value = Number(toOnly[1] || toOnly[2]); ev.label = `Oil → $${ev.value}/bbl`; }
      else if (pct !== null) { const down = /fall|drop|crash|plunge|collapse|down/.test(t); ev.mode = 'multiply'; ev.value = 1 + (down ? -pct : pct) / 100; ev.label = `Oil ${down ? '−' : '+'}${pct}%`; }
      else if (/crash|collapse|plunge|glut|fall/.test(t)) { ev.mode = 'multiply'; ev.value = 0.6; ev.label = 'Oil price crash (−40%)'; }
      else { ev.mode = 'multiply'; ev.value = 1.45; ev.label = 'Oil price spike (+45%)'; }
      if (war) ev.label = 'War: ' + ev.label;
      events.push(ev);
    }
    if (war) {
      const aggressor = /canad/.test(t) && !/\bus\b/.test(t) ? 'CA' : 'US';
      events.push({ ...blank(), kind: 'macro_shock', variable: 'gov_spending', mode: 'add', value: 1.0, town: aggressor, start, months: months || 12, ramp: 3, label: 'War: defense spending +1% of GDP' });
      events.push({ ...blank(), kind: 'price_shock', variable: 'equities', mode: 'multiply', value: 0.93, town: 'both', start, months: 4, ramp: 1, label: 'War: stock-market sell-off' });
    }

    // ---- tariffs ----
    if (/tarif|duty|duties/.test(t)) {
      const rate = pctNum(/(\d+(?:\.\d+)?)\s*%/) ?? 25;
      const imposer = /(canada|canadian)\s+(?:imposes|puts|adds|retaliat|slaps)|from (?:the )?canad\w* side|by canada|on (?:us|american) /.test(t) ? 'CA' : 'US';
      const items = [];
      if (/wood|lumber|timber|forest/.test(t)) items.push(['mining', 55, 'lumber']);
      if (/steel/.test(t)) items.push(['manu', 15, 'steel']);
      if (/alumin/.test(t)) items.push(['manu', 15, 'aluminum']);
      if (/\bcar|auto|vehicle/.test(t)) items.push(['auto', 100, 'autos']);
      if (/energy|\boil\b|gas/.test(t)) items.push(['oil', 100, 'energy']);
      if (/food|dairy|agri|grain|potash/.test(t)) items.push(['agri', 100, 'food']);
      if (/metal|copper|gold|mineral/.test(t)) items.push(['mining', 40, 'metals']);
      if (/softwar|tech|digital/.test(t)) items.push(['tech', 100, 'tech']);
      if (!items.length || /all goods|everything|across the board/.test(t)) items.push(['manu', 100, 'goods'], ['auto', 100, 'goods'], ['mining', 100, 'goods'], ['agri', 100, 'goods']);
      const merged = {};
      for (const [s, cov, name] of items) { merged[s] = merged[s] || { cov: 0, names: [] }; merged[s].cov = Math.min(100, merged[s].cov + cov); merged[s].names.push(name); }
      for (const s in merged) {
        events.push({ ...blank(), kind: 'tariff', town: imposer, imposer, start, months, ramp: 2, tariff_sectors: [s], tariff_rate: rate, tariff_coverage_pct: merged[s].cov,
          label: `${imposer} ${rate}% tariff on ${imposer === 'US' ? 'Canadian' : 'US'} ${[...new Set(merged[s].names)].join(' & ')}` });
      }
    }

    // ---- new building / node ----
    const nodeM = /(?:add|build|create|open|new)\s+(?:a\s+|an\s+|the\s+)?(?:new\s+)?(?:node|building|industry|plant|facility|center|centre|hub|sector)?\s*(?:for|of|called|named)?\s*(?:the\s+|a\s+)?([a-z][a-z &-]{2,40})/.exec(t);
    if (/\b(node|building|plant|facility|hub|cent(er|re)s?)\b/.test(t) && nodeM && !/tarif/.test(t)) {
      let name = nodeM[1].replace(/\b(in|at|to|on|for|with)\b.*$/, '').trim();
      if (!name || /^(node|building)$/.test(name)) name = 'new industry';
      const kw = name + ' ' + t;
      const preset = /data|tech|ai\b|cloud|server/.test(kw) ? { icon: '🖥️', zone: 'ind', share: 2, growth: 8, jobs: 0.5, sup: [['util', .45], ['constr', .25], ['tech', .3]], cus: [['tech', .4], ['fin', .2], ['prof', .1], ['port', .3]] }
        : /lng|gas|pipeline|refiner/.test(kw) ? { icon: '🛢️', zone: 'ind', share: 1.5, growth: 3, jobs: 0.3, sup: [['oil', .5], ['constr', .3], ['trans', .2]], cus: [['port', .7], ['util', .3]] }
        : /mine|lithium|copper|critical/.test(kw) ? { icon: '⛏️', zone: 'ind', share: 1, growth: 4, jobs: 0.4, sup: [['util', .3], ['constr', .3], ['trans', .4]], cus: [['manu', .5], ['port', .5]] }
        : /battery|ev\b|electric vehicle|gigafactory/.test(kw) ? { icon: '🔋', zone: 'ind', share: 1.2, growth: 6, jobs: 0.8, sup: [['mining', .4], ['util', .2], ['manu', .4]], cus: [['auto', .7], ['port', .3]] }
        : /hospital|clinic|health/.test(kw) ? { icon: '🏥', zone: 'civ', share: 1, growth: 3, jobs: 1.5, sup: [['manu', .4], ['prof', .3], ['re', .3]], cus: [['H', .5], ['gov', .5]] }
        : /stadium|casino|resort|tourism|park/.test(kw) ? { icon: '🎡', zone: 'com', share: 0.6, growth: 3, jobs: 1, sup: [['agri', .3], ['re', .3], ['util', .4]], cus: [['H', .7], ['port', .3]] }
        : { icon: '🏭', zone: 'ind', share: 1, growth: 3, jobs: 0.8, sup: [['manu', .4], ['util', .3], ['trans', .3]], cus: [['retail', .5], ['port', .5]] };
      const title = name.replace(/\b\w/g, (ch) => ch.toUpperCase());
      events.push({ ...blank(), kind: 'new_node', town, start, months: 0, ramp: 18, label: `New: ${title}`,
        node: { key: name.replace(/[^a-z]/g, '').slice(0, 10) || 'node', name: title, short: title.slice(0, 16), icon: preset.icon, zone: preset.zone,
          gdp_share_pct: pctNum(/(\d+(?:\.\d+)?)\s*%\s*of\s*gdp/) ?? preset.share, growth_pct: preset.growth, jobs_share_pct: preset.jobs,
          suppliers: preset.sup.map(([sector, weight]) => ({ sector, weight })), customers: preset.cus.map(([sector, weight]) => ({ sector, weight })) } });
    }

    // ---- macro shocks ----
    if (/recession|depression|downturn|financial crisis|crash/.test(t) && !/oil/.test(t)) {
      events.push({ ...blank(), variable: 'gdp_growth', mode: 'add', value: /depression/.test(t) ? -8 : -4.5, town, start, months: months || 9, ramp: 2, label: 'Recession shock' });
      events.push({ ...blank(), kind: 'price_shock', variable: 'equities', mode: 'multiply', value: 0.75, town, start, months: months || 9, ramp: 3, label: 'Bear market' });
    }
    if (/pandemic|covid|lockdown/.test(t)) {
      events.push({ ...blank(), variable: 'gdp_growth', mode: 'add', value: -12, town, start, months: months || 4, ramp: 1, label: 'Pandemic lockdowns' });
      events.push({ ...blank(), kind: 'sector_shock', sector: 'hosp', value: -60, town, start, months: months || 6, ramp: 1, label: 'Hospitality shutdown' });
      events.push({ ...blank(), kind: 'price_shock', variable: 'oil', mode: 'multiply', value: 0.6, town: 'both', start, months: months || 6, ramp: 1, label: 'Oil demand collapse' });
    }
    const rateM = /(fed|federal reserve|boc|bank of canada|central bank)s?[^.]*?(cut|hike|raise|lower|set)s?[^.]*?(?:to\s*)?(\d+(?:\.\d+)?)\s*%/.exec(t);
    if (rateM) {
      const c = /boc|bank of canada/.test(rateM[1]) ? 'CA' : rateM[1] === 'central bank' ? 'both' : 'US';
      events.push({ ...blank(), variable: 'policy_rate', mode: 'set', value: Number(rateM[3]), town: c, start, months: months || 12, ramp: 2, label: `${c === 'CA' ? 'BoC' : 'Fed'} rate → ${rateM[3]}%` });
    }
    if (/(boom|surge|bubble)/.test(t) && /ai|tech/.test(t) && !events.some((e) => e.kind === 'new_node')) {
      events.push({ ...blank(), kind: 'sector_shock', sector: 'tech', value: 15, town, start, months: months || 24, ramp: 3, label: 'Tech boom' });
    }
    if (/(replac|automat|eliminat|wipe)/.test(t) && /job|work/.test(t)) {
      const secMap = [['tech', /tech|software|developer|programm/], ['fin', /bank|financ/], ['prof', /office|admin|clerical|white.collar|professional/], ['fin', /office|white.collar|back.office/], ['manu', /factor|manufactur/], ['trans', /driver|truck|logistic/], ['retail', /retail|cashier/], ['media', /media|journalis/]];
      const hits = secMap.filter(([, re]) => re.test(t)).map(([k]) => k);
      const frac = /most|majority/.test(t) ? -60 : /all|fully|every/.test(t) ? -80 : /half/.test(t) ? -50 : -30;
      const re = /(\d+)\s*%[^.]*?(find|get|land)\s+(new\s+)?(jobs?|work)/.exec(t);
      for (const sec of [...new Set(hits.length ? hits : ['prof'])]) events.push({ ...blank(), kind: 'sector_shock', sector: sec, value: 0, jobs_pct: frac, reemploy_pct: re ? Number(re[1]) : 50, town, start, months: 0, ramp: 12, label: `AI automation: ${sec} jobs ${frac}%` });
    }
    if (/immigra/.test(t)) {
      const up = /increase|surge|more|boom|open/.test(t);
      events.push({ ...blank(), variable: 'pop_growth', mode: 'add', value: up ? 1.5 : -1, town, start, months: months || 36, ramp: 6, label: up ? 'Immigration surge' : 'Immigration cuts' });
    }
    return { title: events.map((e) => e.label).join(' · ') || 'Unrecognized scenario', interpretation: events.length ? 'Parsed with the offline rule-based parser. Start the Node server with Ollama to let the AI interpret free-form scenarios.' : 'The offline parser could not map this request. Start the Node server (npm start) with Ollama running so the AI can interpret it.', events };
  }
  global.EcoNLP = { parse };
})(window);
