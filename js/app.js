/* EcoSim v1 — UI controller */
(function () {
  const { Sim, label, D, setPeriod, PERIOD_LIMITS } = window.EcoEngine;
  const ACT = window.ECO_ACTUALS;
  // the simulated period and seed can come from the URL, so a run can be shared: ?start=2016&takeover=2017&end=2027&known=1&seed=7
  // (known=1: events-aware backtest, the model is told the actual world prices, policy and critical events)
  const QS = new URLSearchParams(location.search);
  try { setPeriod({ start: +QS.get('start') || undefined, takeover: +QS.get('takeover') || undefined, end: +QS.get('end') || undefined, known: QS.get('known') === '1' }); } catch { setPeriod(); }
  if (QS.get('seed')) document.getElementById('seed').value = QS.get('seed');
  const MS_PER_MONTH = 500; // 1× speed → 10 years in 60 seconds
  const COL = { US: '#4f8cff', CA: '#ff5a5f', US2: '#9cc0ff', CA2: '#ffa3a6', gold: '#f5c04a', green: '#2fd17c' };
  const $ = (id) => document.getElementById(id);

  let sim, base, scenarios = [], running = false, speed = 1, acc = 0, lastT = performance.now();
  let newsShown = 0, annualShown = 0, summaryShown = false;

  // ---------- formatting ----------
  const SYM = { US: '$', CA: 'C$' };
  function money(v, sym = '$', d) {
    const a = Math.abs(v); let s;
    if (a >= 1e12) s = (a / 1e12).toFixed(d ?? 2) + 'T';
    else if (a >= 1e9) s = (a / 1e9).toFixed(d ?? 2) + 'B';
    else if (a >= 1e6) s = (a / 1e6).toFixed(d ?? 1) + 'M';
    else if (a >= 1e3) s = (a / 1e3).toFixed(d ?? 0) + 'K';
    else s = a.toFixed(0);
    return (v < 0 ? '−' : '') + sym + s;
  }
  const pct = (v, d = 1) => v.toFixed(d) + '%';
  const spct = (v, d = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d) + '%';
  const spp = (v, d = 2) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d) + ' pp';
  const num = (v, d = 0) => v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  const cls = (v, invert) => (v === 0 ? '' : (v > 0) !== !!invert ? 'up' : 'down');

  // ---------- timeline ----------
  function drawTimeline() {
    const yrs = D.END - D.T0, step = yrs > 12 ? 2 : 1;
    $('tlLabels').innerHTML = Array.from({ length: yrs + 1 }, (_, i) => i).filter((i) => i % step === 0 || i === yrs)
      .map((i) => `<span style="left:${i / yrs * 100}%">${D.T0 + i}</span>`).join('');
    const h = D.HIST_MONTHS / D.MONTHS * 100;
    $('tlHist').style.width = h + '%'; $('tlMarker').style.left = h + '%';
    $('subtitle').textContent = `Two-town economy · U.S. vs Canada · ${D.T0} → ${D.END}${D.TP < 2026 ? ` · model takes over in ${D.TP}` : ''}`;
  }
  drawTimeline();

  // ---------- published data to compare with after the takeover (js/actuals.js) ----------
  const ymOfT = (t) => { const k = Math.round(t * 12); return `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`; };
  const gdpYoY = {}; // quarterly real GDP, % change from a year earlier, placed at the middle month of each quarter
  if (ACT) for (const [c, q] of [['us', ACT.quarterly.us_gdp], ['ca', ACT.quarterly.ca_gdp]]) {
    let lvl = 100; const lv = q.values.map((g) => (lvl *= (1 + g / 100) ** 0.25)); const [y0, m0] = q.start.split('-').map(Number);
    lv.forEach((v, i) => { if (i >= 4) { const k = y0 * 12 + m0 - 1 + i * 3 + 1; gdpYoY[`${c}|${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`] = (v / lv[i - 4] - 1) * 100; } });
  }
  const actualAt = (name, ym) => (name.endsWith('_gdp') ? gdpYoY[`${name.slice(0, 2)}|${ym}`] : ACT.at(name, ym));
  let actualCache = null;
  function actualFor(names) {
    if (!ACT || !names) return null;
    const key = `${D.T0}|${D.TP}|${D.END}|${names.join(',')}`;
    actualCache = actualCache && actualCache.period === `${D.T0}|${D.TP}|${D.END}|${D.KNOWN}` ? actualCache : { period: `${D.T0}|${D.TP}|${D.END}|${D.KNOWN}` };
    if (actualCache[key] !== undefined) return actualCache[key];
    const xs = []; for (let k = 0; k <= (D.END - D.TP) * 12; k++) xs.push(D.TP + k / 12);
    const ys = names.map((n) => (n ? xs.map((t) => actualAt(n, ymOfT(t))) : null)).map((a) => (a && a.some(Number.isFinite) ? a : null));
    return (actualCache[key] = ys.some(Boolean) ? { xs, ys } : null);
  }

  // ---------- charts ----------
  const S = (name, color, extra) => Object.assign({ name, color }, extra || {});
  const usd0 = (v) => money(v, '$', Math.abs(v) >= 1e9 ? 1 : 0);
  const CHARTS = [
    { title: 'Nominal GDP · annualized (US$)', series: [S('Liberty Falls', COL.US), S('Maple Ridge', COL.CA)], fmt: (v, h) => money(v, '$', h ? 2 : 1),
      get: (U, C) => [U.Nusd, C.Nusd] },
    { title: 'Real GDP growth · year over year', series: [S('Liberty Falls', COL.US), S('Maple Ridge', COL.CA)], fmt: (v) => pct(v, 1), zero: true,
      get: (U, C) => [U.realYoY, C.realYoY], act: ['us_gdp', 'ca_gdp'] },
    { title: 'GDP per capita (US$)', series: [S('Liberty Falls', COL.US), S('Maple Ridge', COL.CA)], fmt: (v) => money(v, '$', 1),
      get: (U, C) => [U.gdpPcUsd, C.gdpPcUsd] },
    { title: 'Inflation & central bank rates', series: [S('US CPI', COL.US), S('CA CPI', COL.CA), S('Fed rate', COL.US2, { dash: 1, width: 1.6 }), S('BoC rate', COL.CA2, { dash: 1, width: 1.6 })],
      fmt: (v) => pct(v, 1), zero: true, get: (U, C) => [U.infl, C.infl, U.policy, C.policy], act: ['us_cpi', 'ca_cpi', 'fed', 'boc'] },
    { title: 'Unemployment rate', series: [S('Liberty Falls', COL.US), S('Maple Ridge', COL.CA)], fmt: (v) => pct(v, 1),
      get: (U, C) => [U.u, C.u], act: ['us_u', 'ca_u'] },
    { title: 'Stocks & bonds · total return (start = 100, local)', series: [S('S&P 500', COL.US), S('S&P/TSX', COL.CA), S('US Treasuries', COL.US2, { dash: 1, width: 1.6 }), S('Canada bonds', COL.CA2, { dash: 1, width: 1.6 })],
      fmt: (v) => v.toFixed(0), get: (U, C) => [U.eqTR, C.eqTR, U.bondTR, C.bondTR] },
    { title: 'Bond yields & mortgage rates', series: [S('US 10Y', COL.US), S('CA 10Y', COL.CA), S('US 30Y mortgage', COL.US2, { dash: 1, width: 1.6 }), S('CA 5Y mortgage', COL.CA2, { dash: 1, width: 1.6 })],
      fmt: (v) => pct(v, 1), get: (U, C) => [U.y10, C.y10, U.mort, C.mort], act: ['us_y10', 'ca_y10', 'us_mort', null] },
    { title: 'Oil (US$/bbl) & USD/CAD (right axis)', series: [S('WTI', COL.gold), S('WCS', '#c98a2b', { dash: 1 }), S('USD/CAD', COL.green, { axis: 'right', width: 1.6 })],
      fmt: (v) => '$' + v.toFixed(0), rfmt: (v) => v.toFixed(2), get: (U, C, G) => [G.wti, G.wcs, G.fx], act: ['wti', null, 'fx'] },
    { title: 'Town tax revenue · annualized (US$)', series: [S('Liberty Falls', COL.US), S('Maple Ridge', COL.CA)], fmt: (v, h) => money(v, '$', h ? 2 : 1),
      get: (U, C) => [U.revUsd, C.revUsd] },
    { title: 'Budget balance (% GDP) & debt (% GDP, right)', series: [S('US balance', COL.US), S('CA balance', COL.CA), S('US debt', COL.US2, { dash: 1, axis: 'right', width: 1.6 }), S('CA debt', COL.CA2, { dash: 1, axis: 'right', width: 1.6 })],
      fmt: (v) => pct(v, 0), rfmt: (v) => v.toFixed(0) + '%', zero: true, get: (U, C) => [U.bal, C.bal, U.debt, C.debt] },
    { title: 'Average home price (US$)', series: [S('Liberty Falls', COL.US), S('Maple Ridge', COL.CA)], fmt: (v) => usd0(v),
      get: (U, C) => [U.homeUsd, C.homeUsd] },
    { title: 'Household net worth per resident (US$)', series: [S('Liberty Falls', COL.US), S('Maple Ridge', COL.CA)], fmt: (v) => usd0(v),
      get: (U, C, G) => [U.nwPc, C.nwPc.map((v, i) => v / G.fx[i])] },
  ];
  const charts = CHARTS.map((c) => new LineChart($('charts'), { ...c, x0: D.T0, x1: D.END, projFrom: D.TP, label: (k) => label(k) }));

  // ---------- sim-town map ----------
  const map = new TownMap($('map'));

  // ---------- stocks + ticker ----------
  function buildStocks() {
    const col = (c) => `<div><h4 style="margin:0 0 6px">${D.towns[c].flag} ${c === 'US' ? 'Liberty Falls Exchange (US$)' : 'Maple Ridge Exchange (C$)'}</h4>` +
      sim.companies.filter((x) => x.town === c).map((x) => `<div class="stk"><span class="tk" style="color:${c === 'US' ? COL.US2 : COL.CA2}">${x.tk}</span>
        <span class="nm" title="${x.name}">${x.name}</span><span class="r" id="px-${x.tk}"></span><span class="r" id="ytd-${x.tk}"></span><canvas id="sp-${x.tk}"></canvas></div>`).join('') + '</div>';
    $('stocks').innerHTML = col('US') + col('CA');
    const items = [['SPX', 'S&P 500'], ['TSX', 'S&P/TSX'], ['WTI', 'WTI'], ['WCS', 'WCS'], ['FX', 'USD/CAD'], ['UST', 'US 10Y'], ['GOC', 'CA 10Y']]
      .map(([id, n]) => `<span><b>${n}</b><span id="tk-${id}"></span></span>`)
      .concat(sim.companies.map((x) => `<span><b>${x.tk}</b><span id="tk-${x.tk}"></span></span>`));
    $('tickerInner').innerHTML = items.join('');
  }

  // ---------- annual table ----------
  function buildAnnualHeader() {
    const cols = ['GDP', 'Real', 'CPI', 'Unemp', 'Revenue', 'Balance', 'Debt', 'GDP/cap $'];
    $('annual').innerHTML = `<thead><tr><th></th><th colspan="8" class="grp us">🇺🇸 Liberty Falls (US$)</th><th colspan="8" class="grp ca sep">🇨🇦 Maple Ridge (C$)</th><th colspan="2" class="sep"></th></tr>
      <tr><th>Year</th>${cols.map((c) => `<th>${c}</th>`).join('')}${cols.map((c, i) => `<th class="${i === 0 ? 'sep' : ''}">${c}</th>`).join('')}<th class="sep">WTI</th><th>USD/CAD</th></tr></thead><tbody></tbody>`;
  }
  function appendAnnualRow(r) {
    const cells = (c) => {
      const a = r[c], s = SYM[c];
      return [money(a.gdp, s, 2), `<span class="${cls(a.realG)}">${spct(a.realG)}</span>`, pct(a.infl), pct(a.u), money(a.rev, s, 2),
        `<span class="${cls(a.bal)}">${spct(a.bal)}</span>`, pct(a.debt, 0), money(a.gdpPcUsd, '$', 1)];
    };
    const us = cells('US'), ca = cells('CA');
    const tr = document.createElement('tr');
    if (r.year >= D.TP) tr.className = 'proj';
    tr.innerHTML = `<td>${r.year}${r.year >= D.TP ? ' <span class="tag proj">P</span>' : ''}</td>${us.map((x) => `<td>${x}</td>`).join('')}${ca.map((x, i) => `<td class="${i === 0 ? 'sep' : ''}">${x}</td>`).join('')}<td class="sep">$${r.wti.toFixed(0)}</td><td>${r.fx.toFixed(3)}</td>`;
    $('annual').querySelector('tbody').appendChild(tr);
  }

  // ---------- render ----------
  function setText(id, txt, className) {
    const el = $(id); if (!el) return;
    el.textContent = txt;
    if (className !== undefined) el.className = el.className.split(' ').filter((x) => !['up', 'down'].includes(x)).concat(className ? [className] : []).join(' ');
  }
  function delta(id, now, start, mode, invert) {
    const el = $(id + '-d'); if (!el) return;
    let txt, v;
    if (mode === 'pp') { v = now - start; txt = spp(v) + ' since ' + D.T0; }
    else { v = (now / start - 1) * 100; txt = spct(v) + ' since ' + D.T0; }
    el.textContent = txt; el.className = 'd ' + cls(Math.abs(v) < 1e-9 ? 0 : v, invert);
  }

  function renderCharts() {
    const U = sim.T.US.hist, C = sim.T.CA.hist, G = sim.G.hist;
    const xs = U.N.map((_, i) => D.T0 + i / 12);
    const hasSc = scenarios.length > 0;
    const B = hasSc ? [base.T.US.hist, base.T.CA.hist, base.G.hist] : null;
    charts.forEach((ch, i) => ch.set(xs, CHARTS[i].get(U, C, G), hasSc ? CHARTS[i].get(...B) : null, actualFor(CHARTS[i].act)));
  }

  function renderSectors(c) {
    const T = sim.T[c], m = sim.m, s = SYM[c];
    const rows = [...T.sectors].sort((a, b) => b.nominal - a.nominal);
    const max = rows[0].nominal;
    $('sectors' + c).innerHTML = `<div class="srow head"><span></span><span>Industry</span><span>Share of GDP</span><span class="r">GDP/yr</span><span class="r">Real YoY</span><span class="r">Jobs</span></div>` +
      rows.map((x) => {
        const yoy = m >= 12 && x.realHist[m - 12] > 0 ? (x.realHist[m] / x.realHist[m - 12] - 1) * 100 : null;
        return `<div class="srow" title="${x.name}"><span>${x.icon}</span><span>${x.name}</span>
          <span><div class="bar"><div style="width:${(x.nominal / max * 100).toFixed(1)}%"></div></div><span class="muted">${pct(x.nominal / T.N * 100)}</span></span>
          <span class="r">${money(x.nominal, s)}</span><span class="r ${yoy === null ? '' : cls(yoy)}">${yoy === null ? '—' : spct(yoy)}</span><span class="r">${num(x.emp)}</span></div>`;
      }).join('');
  }

  function renderRevenue() {
    const col = (c) => {
      const T = sim.T[c], r = T.rev, s = SYM[c];
      const lines = c === 'US'
        ? [['Personal income tax', r.pit], ['Payroll (Social Security/Medicare)', r.payroll], ['Corporate income tax', r.corp], ['Sales & excise tax', r.sales], ['Property tax', r.prop], ['Oil & gas severance', r.royalty], ['Tariffs / customs', r.customs], ['Other (fees, permits…)', r.other]]
        : [['Personal income tax', r.pit], ['Payroll (CPP/EI)', r.payroll], ['Corporate income tax', r.corp], ['GST/HST/PST', r.sales], ['Property tax', r.prop], ['Resource royalties', r.royalty], ['Customs / counter-tariffs', r.customs], ['Other (fees, Crown corps…)', r.other]];
      const mx = Math.max(...lines.map((l) => l[1]));
      return `<div class="revcol ${c.toLowerCase()}"><h4>${D.towns[c].flag} ${D.towns[c].name}</h4>` +
        lines.map(([n, v]) => `<div class="rline"><div><div class="lab"><span>${n}</span><span>${pct(v / T.revenue * 100, 0)}</span></div><div class="bar"><div style="width:${(v / mx * 100).toFixed(1)}%"></div></div></div><div class="val">${money(v, s, 1)}</div></div>`).join('') +
        `<div class="rtotal"><span>Total revenue</span><span>${money(T.revenue, s, 2)}</span></div>
         <div class="rsub"><span>Spending (incl. interest)</span><span>${money(T.spend, s, 2)}</span></div>
         <div class="rsub"><span>Interest on debt</span><span>${money(T.interest, s, 1)}</span></div>
         <div class="rsub"><span>Budget balance</span><span class="${cls(T.balance)}">${money(T.balance, s, 2)} (${spct(T.balance / T.N * 100)} GDP)</span></div>
         <div class="rsub"><span>Public debt</span><span>${money(T.debt, s, 2)} (${pct(T.debt / T.N * 100, 0)} GDP)</span></div>
         <div class="rsub"><span>Revenue per resident</span><span>${money(T.revenue / T.pop, s, 1)}</span></div></div>`;
    };
    $('revenue').innerHTML = col('US') + col('CA');
  }

  function renderWealth() {
    const col = (c) => {
      const T = sim.T[c], hh = T.hh, s = SYM[c], p = T.pop;
      const lines = [['🏠 Real estate', hh.realEstate], ['📈 Stocks & funds', hh.equities], ['📜 Bonds', hh.bonds], ['💵 Deposits & cash', hh.deposits], ['🏦 Mortgages', -hh.mortgages], ['💳 Consumer debt', -hh.consumer]];
      const mx = Math.max(...lines.map((l) => Math.abs(l[1])));
      return `<div class="revcol ${c.toLowerCase()}"><h4>${D.towns[c].flag} ${D.towns[c].name}</h4>` +
        lines.map(([n, v]) => `<div class="rline"><div><div class="lab"><span>${n}</span></div><div class="bar"><div style="width:${(Math.abs(v) / mx * 100).toFixed(1)}%;${v < 0 ? 'opacity:.45' : ''}"></div></div></div><div class="val ${v < 0 ? 'down' : ''}">${money(v / p, s, 1)}</div></div>`).join('') +
        `<div class="rtotal"><span>Net worth / resident</span><span>${money(T.netWorth / p, s, 1)}</span></div>
         <div class="rsub"><span>Town total net worth</span><span>${money(T.netWorth, s, 2)}</span></div>
         <div class="rsub"><span>Disposable income / resident</span><span>${money(T.dpi / p, s, 1)}</span></div>
         <div class="rsub"><span>Saving rate</span><span>${pct(sim.macro[c].saving)}</span></div>
         <div class="rsub"><span>Debt-to-income</span><span>${pct((hh.mortgages + hh.consumer) / T.dpi * 100, 0)}</span></div></div>`;
    };
    $('wealth').innerHTML = col('US') + col('CA');
  }

  function renderStocks() {
    const m = sim.m;
    for (const x of sim.companies) {
      const ytdBase = m >= 12 ? x.hist[Math.floor(m / 12) * 12 - 1] : x.p0;
      const ytd = (x.price / ytdBase - 1) * 100;
      setText('px-' + x.tk, (x.town === 'US' ? '$' : 'C$') + x.price.toFixed(2));
      setText('ytd-' + x.tk, spct(ytd), 'r ' + cls(ytd));
      sparkline($('sp-' + x.tk), x.hist.slice(-36), x.town === 'US' ? COL.US2 : COL.CA2);
      const mo = x.hist.length > 1 ? (x.price / x.hist[x.hist.length - 2] - 1) * 100 : 0;
      setText('tk-' + x.tk, ` ${x.price.toFixed(2)} ${mo >= 0 ? '▲' : '▼'}${Math.abs(mo).toFixed(1)}%`, cls(mo));
    }
    const U = sim.T.US.hist, C = sim.T.CA.hist, G = sim.G.hist, k = sim.m;
    const tk = (id, arr, d) => { const now = arr[k], prev = arr[Math.max(0, k - 1)], ch = (now / prev - 1) * 100; setText('tk-' + id, ` ${num(now, d)} ${ch >= 0 ? '▲' : '▼'}${Math.abs(ch).toFixed(1)}%`, cls(ch)); };
    tk('SPX', U.eq, 0); tk('TSX', C.eq, 0); tk('WTI', G.wti, 2); tk('WCS', G.wcs, 2); tk('FX', G.fx, 4); tk('UST', U.y10, 2); tk('GOC', C.y10, 2);
  }

  function renderNews() {
    const ev = sim.events;
    const box = $('news');
    for (; newsShown < ev.length; newsShown++) {
      const e = ev[newsShown];
      const flag = e.town === 'US' ? '🇺🇸' : e.town === 'CA' ? '🇨🇦' : '🇺🇸🇨🇦';
      const div = document.createElement('div');
      div.className = 'nitem' + (e.user ? ' user' : '');
      const tg = e.user ? ['user', 'YOU'] : e.proj ? ['proj', 'PROJ'] : ['hist', 'HIST'];
      div.innerHTML = `<span class="dt">${e.label}</span><span><span class="tag ${tg[0]}">${tg[1]}</span></span><span>${flag} ${e.text}</span>`;
      box.prepend(div);
    }
  }

  function renderMap() {
    const m = sim.m, G = sim.G;
    let maxGdpUsd = 1;
    const towns = {};
    for (const c of ['US', 'CA']) {
      const T = sim.T[c], s = SYM[c], fx = T.fxToUsd, mc = sim.macro[c], cfg = D.towns[c];
      const nodes = {};
      for (const x of T.sectors) {
        const yoy = m >= 12 && x.realHist[m - 12] > 0 ? (x.realHist[m] / x.realHist[m - 12] - 1) * 100 : null;
        maxGdpUsd = Math.max(maxGdpUsd, x.nominal * fx);
        const det = [`GDP ${money(x.nominal, s)}/yr · ${pct(x.nominal / T.N * 100)} of town GDP`,
          `${num(x.emp)} jobs · real growth ${yoy === null ? 'n/a yet' : spct(yoy)} YoY`];
        if (x.key === 'gov') det.push(`Tax revenue ${money(T.revenue, s)}/yr · balance ${spct(T.balance / T.N * 100)} GDP`, `Public debt ${money(T.debt, s)} (${pct(T.debt / T.N * 100, 0)} of GDP)`);
        if (x.key === 'fin') det.push(`${c === 'US' ? 'Fed' : 'BoC'} rate ${pct(mc.policy, 2)} · 10Y ${pct(mc.y10, 2)} · ${cfg.indexName} ${num(mc.eq)}`, `Mortgages outstanding ${money(T.hh.mortgages, s)}`);
        if (x.key === 'oil') det.push(`${c === 'US' ? 'WTI' : 'WCS'} $${(c === 'US' ? G.wti : G.wcs).toFixed(2)}/bbl`);
        if (x.key === 're') det.push(`Avg home ${money(T.hist.home[m], s, 0)} · mortgage ${pct(mc.mort, 2)}`);
        nodes[x.key] = { label: x.def.short, icon: x.def.bicon, zone: x.def.zone, gdpUsd: x.nominal * fx, yoy, isNew: !!x.user,
          sub: `${money(x.nominal, s, x.nominal >= 1e9 ? 2 : 0)}/yr · ${num(x.emp)} jobs`, subShort: `${money(x.nominal, s, x.nominal >= 1e9 ? 2 : 0)}/yr`, details: det };
      }
      nodes.H = { label: 'Homes & Families', icon: '🏡', zone: 'res', gdpUsd: 0, yoy: null,
        sub: `${num(T.pop)} residents`,
        details: [`Population ${num(T.pop)} · ${num(T.emp)} employed · unemployment ${pct(mc.u)}`,
          `Disposable income ${money(T.dpi, s)}/yr · saving rate ${pct(mc.saving)}`,
          `Net worth ${money(T.netWorth / T.pop, s, 0)} per resident`] };
      nodes.port = { label: 'Port · World', icon: '🚢', zone: 'port', gdpUsd: 0, yoy: null,
        sub: `net ${money((T.X - T.M) / 12, s, 0)}/mo`,
        details: [`Exports ${money(T.X, s)}/yr · imports ${money(T.M, s)}/yr`, `${pct(mc.bil * 100, 0)} of exports go to ${c === 'US' ? 'Canada' : 'the U.S.'} · tariff rate ${pct(mc.tariff)}`] };
      const g = T.hist.realYoY[m];
      towns[c] = {
        name: cfg.name, pop: T.pop, fx, nodes,
        hud: {
          title: `${cfg.flag} ${cfg.name} · ${c === 'US' ? 'U.S.' : 'Canada'}`,
          line1a: `Pop ${num(T.pop)} · Unemp ${pct(mc.u)} · CPI ${pct(mc.infl)}`,
          line1b: `${c === 'US' ? 'Fed' : 'BoC'} ${pct(mc.policy, 2)} · Tax revenue ${money(T.revenue, s)}/yr`,
          line1: `Pop ${num(T.pop)} · Unemp ${pct(mc.u)} · CPI ${pct(mc.infl)} · ${c === 'US' ? 'Fed' : 'BoC'} ${pct(mc.policy, 2)} · Tax revenue ${money(T.revenue, s)}/yr`,
          gdp: `GDP ${money(T.N, s)}/yr${c === 'CA' ? ` (≈${money(T.N * fx, '$')} US)` : ''}`,
          line2: `real ${spct(g)} YoY · ${money(T.N / T.pop, s, 1)} per person`,
          gColor: g >= 0 ? '#7dffb4' : '#ffb0b0',
        },
      };
    }
    map.running = running;
    map.update({ graph: sim.graph, towns, maxGdpUsd,
      fmt: (v, c) => money(v, SYM[c], Math.abs(v) >= 1e9 ? 2 : Math.abs(v) >= 1e7 ? 0 : 1),
      fmtUsd: (v) => money(v, 'US$', Math.abs(v) >= 1e7 ? 0 : 1) });
  }

  function render() {
    const m = sim.m;
    setText('date', label(m));
    const ph = $('phase');
    if (sim.done) { ph.textContent = `✓ ${D.END - D.T0} years simulated · ${label(0)} → ${label(D.MONTHS)}`; ph.className = 'phase done'; }
    else if (!running && m === 0) { ph.textContent = 'Ready · press Start'; ph.className = 'phase hist'; }
    else if (m < D.HIST_MONTHS) { ph.textContent = 'Historical calibration · real data'; ph.className = 'phase hist'; }
    else { ph.textContent = `${D.TP < 2026 ? 'Backtest projection' : 'Projection'} · scenario #${sim.seed}`; ph.className = 'phase proj'; }
    renderBacktestNote();
    $('tlFill').style.width = (m / D.MONTHS * 100) + '%';
    renderCharts();
    renderSectors('US'); renderSectors('CA'); renderRevenue(); renderWealth(); renderStocks(); renderNews(); renderMap(); renderImpact();
    while (annualShown < sim.annual.length) appendAnnualRow(sim.annual[annualShown++]);
    if (sim.done && !summaryShown) { summaryShown = true; setTimeout(showSummary, 400); }
  }

  // ---------- model vs actual, after the takeover ----------
  function renderBacktestNote() {
    const el = $('btNote');
    const fx = actualFor(['fx']);
    if (!fx) { el.hidden = true; return; }
    const H = D.HIST_MONTHS, last = Math.min(sim.m, H + fx.xs.length - 1);
    let n = 0, err = 0, rw = 0, lastA = -1; const rw0 = sim.G.hist.fx[H - 1];
    for (let k = H; k <= last; k++) { const a = fx.ys[0][k - H]; if (!Number.isFinite(a)) continue; n++; lastA = k; err += Math.abs(sim.G.hist.fx[k] - a); rw += Math.abs(rw0 - a); }
    const dataEnd = fx.xs[fx.ys[0].reduce((j, v, i) => (Number.isFinite(v) ? i : j), 0)];
    const lead = `The model takes over in <b>Jan ${D.TP}</b>${D.KNOWN ? ', <b>events-aware</b>: it is told the actual oil, metal and food prices, the US dollar, government spending, tariffs, population and the critical events (2008 crisis, COVID, shortages), and works out rates, inflation, jobs and USD/CAD itself' : ''}. Thick faded lines on the charts show what actually happened (FRED data to ${label(Math.round((dataEnd - D.T0) * 12))}).`;
    el.innerHTML = n ? `${lead} USD/CAD: model <b>${sim.G.hist.fx[lastA].toFixed(3)}</b> vs actual <b>${fx.ys[0][lastA - H].toFixed(3)}</b> in ${label(lastA)}; average gap <b>${(err / n).toFixed(3)}</b> (keeping the ${label(H - 1)} rate: ${(rw / n).toFixed(3)}).`
      : `${lead} Press Start or ⏭ to compare.`;
    el.hidden = false;
  }

  // ---------- summary ----------
  function showSummary() {
    const U = sim.T.US, C = sim.T.CA, G = sim.G.hist, m = sim.m;
    const fxEnd = G.fx[m];
    const yrsTxt = `${D.END - D.T0} yrs`;
    const realPc = (T, i) => T.hist.real[i] / T.hist.pop[i];
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const rows = [
      [`GDP, ${label(D.MONTHS)} (annualized, local)`, money(U.N, '$', 2), money(C.N, 'C$', 2), null],
      ['GDP in US$', money(U.N, '$', 2), money(C.N / fxEnd, '$', 2), 1],
      ['Nominal GDP growth, ' + yrsTxt, spct((U.N / U.hist.N[0] - 1) * 100), spct((C.N / C.hist.N[0] - 1) * 100), 1, (U.N / U.hist.N[0]), (C.N / C.hist.N[0])],
      ['Real GDP growth, ' + yrsTxt, spct((U.hist.real[m] / U.hist.real[0] - 1) * 100), spct((C.hist.real[m] / C.hist.real[0] - 1) * 100), 1, U.hist.real[m] / U.hist.real[0], C.hist.real[m] / C.hist.real[0]],
      ['Real GDP per person, ' + yrsTxt, spct((realPc(U, m) / realPc(U, 0) - 1) * 100), spct((realPc(C, m) / realPc(C, 0) - 1) * 100), 1, realPc(U, m) / realPc(U, 0), realPc(C, m) / realPc(C, 0)],
      ['GDP per capita (US$)', money(U.hist.gdpPcUsd[m], '$', 1), money(C.hist.gdpPcUsd[m], '$', 1), 1, U.hist.gdpPcUsd[m], C.hist.gdpPcUsd[m]],
      ['Average inflation', pct(avg(U.hist.infl)), pct(avg(C.hist.infl)), -1, avg(U.hist.infl), avg(C.hist.infl)],
      ['Price level increase', spct((U.cpi - 1) * 100), spct((C.cpi - 1) * 100), -1, U.cpi, C.cpi],
      ['Unemployment (end)', pct(sim.macro.US.u), pct(sim.macro.CA.u), -1, sim.macro.US.u, sim.macro.CA.u],
      ['Stock market total return', spct(U.eqTR - 100, 0), spct(C.eqTR - 100, 0), 1, U.eqTR, C.eqTR],
      ['Bond total return', spct(U.bondTR - 100, 0), spct(C.bondTR - 100, 0), 1, U.bondTR, C.bondTR],
      ['Home prices, ' + yrsTxt, spct((U.hpi - 1) * 100, 0), spct((C.hpi - 1) * 100, 0), null],
      ['Tax revenue (annual, local)', money(U.revenue, '$', 2), money(C.revenue, 'C$', 2), null],
      ['Government debt / GDP', pct(U.debt / U.N * 100, 0), pct(C.debt / C.N * 100, 0), -1, U.debt / U.N, C.debt / C.N],
      ['HH net worth / resident (US$)', money(U.netWorth / U.pop, '$', 0), money(C.netWorth / C.pop / fxEnd, '$', 0), 1, U.netWorth / U.pop, C.netWorth / C.pop / fxEnd],
      ['Population', num(U.pop) + ` (${spct((U.pop / U.hist.pop[0] - 1) * 100)})`, num(C.pop) + ` (${spct((C.pop / C.hist.pop[0] - 1) * 100)})`, null],
    ];
    let wu = 0, wc = 0;
    const body = rows.map((r) => {
      let cu = '', cc = '';
      if (r[3] && r[4] !== undefined) {
        const usBetter = r[3] > 0 ? r[4] > r[5] : r[4] < r[5];
        if (usBetter) { cu = 'win'; wu++; } else { cc = 'win'; wc++; }
      } else if (r[3] === 1 && r[1] !== undefined) {
        const a = U.N, b = C.N / fxEnd; if (a > b) { cu = 'win'; wu++; } else { cc = 'win'; wc++; }
      }
      return `<tr><td>${r[0]}</td><td class="${cu}">${r[1]}</td><td class="${cc}">${r[2]}</td></tr>`;
    }).join('');
    const rgU = (U.hist.real[m] / U.hist.real[0] - 1) * 100, rgC = (C.hist.real[m] / C.hist.real[0] - 1) * 100;
    const pcU = (realPc(U, m) / realPc(U, 0) - 1) * 100, pcC = (realPc(C, m) / realPc(C, 0) - 1) * 100;
    const notes = [];
    notes.push(`Over the decade, real output grew <b>${spct(rgU)}</b> in Liberty Falls and <b>${spct(rgC)}</b> in Maple Ridge. Per person that is <b>${spct(pcU)}</b> vs <b>${spct(pcC)}</b>. ${pcU > pcC ? "The U.S. town pulled ahead on productivity, driven mostly by tech, AI and professional services." : "The Canadian town matched or beat the U.S. on per-person growth in this scenario, helped by commodities and a late-decade recovery."}`);
    if (D.T0 <= 2022 && D.TP >= 2025) notes.push(`The ${D.T0}–${D.TP - 1} history shows the classic split. Canada's population boom lifted headline GDP while GDP per person stalled. Its heavier oil, mining and housing exposure made nominal GDP swing with commodity prices and mortgage rates.`);
    const evs = sim.events.filter((e) => e.proj && !/in review|midterm/.test(e.text));
    if (evs.length) notes.push(`Projected shocks in scenario #${sim.seed}: ` + evs.map((e) => `<i>${e.label}</i>: ${e.text.split('.')[0]}`).join('; ') + '.');
    else notes.push(`Scenario #${sim.seed} had a calm ${D.TP}–${D.END - 1} with no major shocks. Try another seed (🎲) to see recessions, oil spikes or AI booms.`);
    $('modalBody').innerHTML = `<h2>📊 ${D.END - D.T0}-year results · ${D.T0} → ${D.END}</h2><div class="muted">Scenario #${sim.seed} · categories won: 🇺🇸 ${wu} · 🇨🇦 ${wc}</div>
      <div class="story"><div class="story-h"><h3>📖 The story of this decade</h3><span id="storySrc" class="muted"></span>
        <span class="story-act"><button class="btn" id="storyCopy" title="Copy the report as text">📋 Copy</button><button class="btn" id="storySave" title="Save the report as a Markdown file">⬇ Save .md</button><button class="btn" id="storyRegen" title="Write the report again">↻ Rewrite</button></span></div>
        <div id="storyBody" class="story-body"></div></div>
      <table class="cmp"><thead><tr><th>Metric</th><th>🇺🇸 Liberty Falls</th><th>🇨🇦 Maple Ridge</th></tr></thead><tbody>${body}</tbody></table>
      <details class="verdict"><summary>Quick notes</summary>${notes.map((n) => `<p style="margin:8px 0 0">${n}</p>`).join('')}</details>
      <div style="margin-top:12px;display:flex;gap:8px"><button class="btn primary" id="mRerun">🎲 Run a new scenario</button><button class="btn" id="mClose">Close</button></div>`;
    $('modal').classList.remove('hidden');
    writeStory(false);
    $('storyRegen').onclick = () => writeStory(true);
    $('storyCopy').onclick = () => { navigator.clipboard.writeText(story.text).then(() => { $('storyCopy').textContent = '✓ Copied'; setTimeout(() => { $('storyCopy').textContent = '📋 Copy'; }, 1500); }); };
    $('storySave').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([`# EcoSim decade report · scenario #${sim.seed}\n\n${story.text}\n`], { type: 'text/markdown' }));
      a.download = `ecosim-report-${sim.seed}${scenarios.length ? '-scenarios' : ''}.md`; a.click(); URL.revokeObjectURL(a.href);
    };
    $('mClose').onclick = () => $('modal').classList.add('hidden');
    $('mRerun').onclick = () => { $('modal').classList.add('hidden'); $('seed').value = Math.floor(Math.random() * 99999); reset(); start(); };
  }


  // ---------- natural-language scenarios ----------
  const EXAMPLES = [
    'In 2027 a one-year war makes oil jump from $40 to $80',
    'US puts a 25% tariff on Canadian wood and steel starting March 2026',
    'Add a node for AI tech centers in both towns',
    'In 2024 the U.S. invades a foreign country and oil spikes',
    'The Bank of Canada cuts rates to 1% in 2027 for two years',
    'A pandemic hits in 2028',
  ];
  $('scExamples').innerHTML = EXAMPLES.map((x) => `<button class="sc-chip" type="button">${x}</button>`).join('');
  $('scExamples').querySelectorAll('.sc-chip').forEach((b) => b.onclick = () => { $('scInput').value = b.textContent; $('scInput').focus(); });

  let fullBaseline = null;
  function baselineSummary() {
    const pkey = `${seedVal()}|${D.T0}|${D.TP}|${D.END}`;
    if (fullBaseline && fullBaseline.key === pkey) return fullBaseline.rows;
    const b = new Sim(seedVal(), []);
    while (!b.done) b.stepMonth();
    const rows = b.annual.map((r) => ({ year: r.year, wti: +r.wti.toFixed(1), usdcad: +r.fx.toFixed(3),
      US: { gdp_bn: +(r.US.gdp / 1e9).toFixed(2), real_growth: +r.US.realG.toFixed(2), cpi: +r.US.infl.toFixed(2), unemp: +r.US.u.toFixed(2), fed: r.US.policy, sp500: Math.round(r.US.eq) },
      CA: { gdp_bn_cad: +(r.CA.gdp / 1e9).toFixed(2), real_growth: +r.CA.realG.toFixed(2), cpi: +r.CA.infl.toFixed(2), unemp: +r.CA.u.toFixed(2), boc: r.CA.policy, tsx: Math.round(r.CA.eq) } }));
    fullBaseline = { key: pkey, rows };
    return rows;
  }
  function scContext() {
    const m = sim.m;
    return {
      seed: seedVal(), current_month: label(m), current_start: `${D.T0 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`,
      historical_until: label(D.HIST_MONTHS - 1), projection_from: label(D.HIST_MONTHS),
      period: { start: D.T0, takeover: D.TP, end: D.END, known: !!D.KNOWN }, timeline: `${label(0)} – ${label(D.MONTHS)}`,
      current_values: { wti: +sim.G.wti.toFixed(1), wcs: +sim.G.wcs.toFixed(1), usdcad: +sim.G.fx.toFixed(3), fed: sim.macro.US.policy, boc: sim.macro.CA.policy },
      baseline_annual: baselineSummary(),
      existing_scenarios: scenarios.map((x) => x.plan.title),
      towns: { US: 'Liberty Falls (1/1000 of the U.S.)', CA: 'Maple Ridge (1/1000 of Canada)' },
    };
  }
  function setStatus(msg, cls) { const el = $('scStatus'); el.innerHTML = msg; el.className = 'sc-status' + (cls ? ' ' + cls : ''); }

  // ---------- AI backends: EcoSim server (Ollama) → in-browser model (WebLLM) → offline rules ----------
  const WL = window.EcoWebLLM;
  let serverAI = null;
  const useBrowserAI = () => !serverAI && WL && WL.supported() && WL.enabled();
  function aiBar(html) { const el = $('aiBar'); el.hidden = !html; el.innerHTML = html || ''; }
  function renderAiBar() {
    if (serverAI || !WL) return aiBar('');
    if (!WL.supported()) return aiBar('🧠 Free-form AI scenarios need WebGPU (a recent Chrome, Edge or Safari). Using the rule-based parser.');
    if (!WL.enabled()) return aiBar('🧠 Turn on the AI to understand free-form scenarios and write run reports. It runs privately in your browser (Qwen2.5-3B) and downloads ~2 GB once. <button class="btn" id="aiOn">Turn on AI</button>');
    aiBar(`🧠 In-browser AI ${WL.isReady() ? 'ready' : 'on (loads on first use)'} · ${WL.MODEL.split('-q4')[0]} <button class="btn" id="aiOff">Turn off</button>`);
  }
  function aiProgress(r) { aiBar(`🧠 Loading the in-browser AI… <b>${Math.round((r.progress || 0) * 100)}%</b> <span class="muted">${String(r.text || '').replace(/</g, '&lt;').slice(0, 120)}</span>`); }
  $('aiBar').onclick = (e) => {
    if (e.target.id === 'aiOn') { WL.setEnabled(true); WL.load(aiProgress).then(renderAiBar, (err) => aiBar(`🧠 Could not load the in-browser AI: ${err.message}. <button class="btn" id="aiOn">Retry</button>`)); aiProgress({ progress: 0, text: 'starting…' }); }
    if (e.target.id === 'aiOff') { WL.setEnabled(false); renderAiBar(); }
  };
  const serverCheck = (async () => {
    if (location.protocol.startsWith('http')) {
      try { const r = await fetch('/api/health', { cache: 'no-store' }); serverAI = r.ok && !!(await r.json()).ok; } catch { serverAI = false; }
    } else serverAI = false;
    renderAiBar();
  })();

  async function interpret(prompt) {
    const ctx = scContext();
    await serverCheck;
    if (serverAI) {
      try {
        const r = await fetch('/api/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, context: ctx }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.plan) return { plan: j.plan, source: `AI (${j.source})` };
        if (r.status !== 404 && r.status !== 405 && j.error) setStatus(`AI call failed (${j.error}). Using the offline parser instead.`, 'err');
      } catch (e) { /* server not available: fall through */ }
    }
    if (useBrowserAI()) {
      try {
        setStatus('The in-browser AI is reading your scenario…', 'busy');
        const plan = await WL.interpret(prompt, ctx, aiProgress);
        renderAiBar();
        return { plan, source: `AI in your browser (${WL.MODEL.split('-q4')[0]} + harness)` };
      } catch (e) { renderAiBar(); setStatus(`In-browser AI failed (${e.message}). Using the offline parser instead.`, 'err'); }
    }
    return { plan: window.EcoNLP.parse(prompt, { currentStart: ctx.current_start }), source: 'offline parser' };
  }

  $('scForm').onsubmit = async (e) => {
    e.preventDefault();
    const prompt = $('scInput').value.trim();
    if (!prompt) return;
    $('scGo').disabled = true;
    const wasRunning = running; running = false; updateBtn();
    setStatus('Interpreting the scenario…', 'busy');
    try {
      const { plan, source } = await interpret(prompt);
      if (!plan.events || !plan.events.length) { setStatus(`Could not turn that into simulation events. ${plan.interpretation || ''}`, 'err'); return; }
      scenarios.push({ id: Date.now(), prompt, plan, source });
      $('scInput').value = '';
      // rewind to just before the scenario starts (if that's in the past) and play it forward
      const starts = plan.events.map((ev) => { const mm = /^(\d{4})-(\d{1,2})/.exec(ev.start || ''); return mm ? (mm[1] - D.T0) * 12 + (mm[2] - 1) : sim.m; });
      const first = Math.max(0, Math.min(...starts));
      const rewind = first <= sim.m;
      const target = rewind ? Math.max(0, first - 2) : sim.m;
      rebuild(target, true);
      summaryShown = false;
      autoPlay = rewind || wasRunning;
      setStatus(`Applied <b>${plan.title}</b> (${plan.events.length} event${plan.events.length > 1 ? 's' : ''}).${rewind ? ` Rewound to ${label(target)} so you can watch it unfold.` : ''} Dotted chart lines show the no-scenario baseline.`);
      renderScenarios();
    } catch (err) {
      setStatus('Something went wrong: ' + err.message, 'err');
    } finally {
      $('scGo').disabled = false;
      running = (autoPlay || wasRunning) && !sim.done; autoPlay = false; lastT = performance.now(); updateBtn();
    }
  };
  let autoPlay = false;

  function describeEvent(ev) {
    const when = ev.start + (ev.months ? ` · ${ev.months} mo` : ' · permanent');
    if (ev.kind === 'tariff') return `🧱 ${ev.imposer} tariff ${ev.tariff_rate}% on ${(ev.tariff_sectors || []).join(', ')}${ev.tariff_coverage_pct && ev.tariff_coverage_pct < 100 ? ` (${ev.tariff_coverage_pct}% of trade)` : ''} <i>${when}</i>`;
    if (ev.kind === 'new_node' && ev.node) return `${ev.node.icon} new ${ev.node.name} in ${ev.town} (${ev.node.gdp_share_pct}% of GDP) <i>${ev.start}</i>`;
    if (ev.kind === 'sector_shock') return `🏭 ${ev.sector} ${ev.value ? `${ev.value > 0 ? '+' : ''}${ev.value} pp growth` : ''}${ev.jobs_pct ? ` · jobs ${ev.jobs_pct > 0 ? '+' : ''}${ev.jobs_pct}%${ev.reemploy_pct ? `, ${ev.reemploy_pct}% find new work` : ''}` : ''} in ${ev.town} <i>${when}</i>`;
    const v = ev.mode === 'set' ? `→ ${ev.value}` : ev.mode === 'multiply' ? `×${(+ev.value).toFixed(2)}` : `${ev.value > 0 ? '+' : ''}${ev.value}`;
    return `${ev.kind === 'price_shock' ? '💲' : '📊'} ${ev.variable} ${v} ${ev.town !== 'both' ? ev.town : ''} <i>${when}</i>`;
  }
  function renderScenarios() {
    $('scList').innerHTML = scenarios.map((sc) => `<div class="sc-card"><div class="h"><span><b>${sc.plan.title}</b> <span class="src">· “${sc.prompt.replace(/</g, '&lt;')}” · ${sc.source}</span></span><button class="x" data-id="${sc.id}" title="Remove scenario">✕</button></div>
      <div class="interp">${sc.plan.interpretation}</div><div class="evs">${sc.plan.events.map((ev) => `<span class="sc-ev">${describeEvent(ev)}</span>`).join('')}</div></div>`).join('');
    $('scList').querySelectorAll('.x').forEach((b) => b.onclick = () => {
      scenarios = scenarios.filter((x) => String(x.id) !== b.dataset.id);
      const wasRunning = running;
      rebuild(sim.m, true); renderScenarios();
      running = wasRunning; updateBtn();
      if (!scenarios.length) setStatus('');
    });
  }

  function renderImpact() {
    const box = $('scImpact');
    if (!scenarios.length) { box.innerHTML = ''; return; }
    const m = sim.m, U = sim.T.US.hist, C = sim.T.CA.hist, BU = base.T.US.hist, BC = base.T.CA.hist;
    const tile = (k, v, b, kind, invert) => {
      const d = kind === 'pp' ? v - b : (v / b - 1) * 100;
      const txt = kind === 'pp' ? spp(d, 2) : kind === '$' ? (d >= 0 ? '+' : '−') + '$' + Math.abs(v - b).toFixed(1) : spct(d, 2);
      const fmtB = kind === 'pp' ? pct(b, 2) : kind === '$' ? '$' + b.toFixed(1) : '';
      return `<div class="imp"><div class="k">${k}</div><div class="v ${Math.abs(d) < 0.005 ? '' : cls(d, invert)}">${txt}</div><div class="b">${fmtB ? 'baseline ' + fmtB : 'vs baseline'}</div></div>`;
    };
    box.innerHTML = `<div class="imp-title">Scenario impact vs. baseline · ${label(m)}</div>` + [
      tile('🇺🇸 Real GDP', U.real[m], BU.real[m]), tile('🇨🇦 Real GDP', C.real[m], BC.real[m]),
      tile('🇺🇸 Inflation', U.infl[m], BU.infl[m], 'pp', true), tile('🇨🇦 Inflation', C.infl[m], BC.infl[m], 'pp', true),
      tile('🇺🇸 Unemployment', U.u[m], BU.u[m], 'pp', true), tile('🇨🇦 Unemployment', C.u[m], BC.u[m], 'pp', true),
      tile('Fed rate', U.policy[m], BU.policy[m], 'pp'), tile('BoC rate', C.policy[m], BC.policy[m], 'pp'),
      tile('WTI oil', sim.G.hist.wti[m], base.G.hist.wti[m], '$'), tile('USD/CAD', sim.G.hist.fx[m], base.G.hist.fx[m]),
      tile('🇺🇸 Tax revenue', U.rev[m], BU.rev[m]), tile('🇨🇦 Tax revenue', C.rev[m], BC.rev[m]),
      tile('S&P 500', U.eq[m], BU.eq[m]), tile('S&P/TSX', C.eq[m], BC.eq[m]),
      tile('🇺🇸 Debt / GDP', U.debt[m], BU.debt[m], 'pp', true), tile('🇨🇦 Debt / GDP', C.debt[m], BC.debt[m], 'pp', true),
      tile('🇺🇸 Workers’ wages', U.wageBill[m], BU.wageBill[m]), tile('🇺🇸 Corporate profits', U.profits[m], BU.profits[m]),
      tile('🇺🇸 Consumer spending', U.C[m], BU.C[m]), tile('🇺🇸 Taxes on pay vs profits', U.laborTax[m], BU.laborTax[m]).replace('</div></div>', ` · corp ${spct((U.corpTax[m] / BU.corpTax[m] - 1) * 100, 1)}</div></div>`),
      tile('🇨🇦 Workers’ wages', C.wageBill[m], BC.wageBill[m]), tile('🇨🇦 Corporate profits', C.profits[m], BC.profits[m]),
      tile('🇨🇦 Consumer spending', C.C[m], BC.C[m]), tile('🇨🇦 Taxes on pay vs profits', C.laborTax[m], BC.laborTax[m]).replace('</div></div>', ` · corp ${spct((C.corpTax[m] / BC.corpTax[m] - 1) * 100, 1)}</div></div>`),
    ].join('');
  }


  // ---------- end-of-run narrative report ----------
  let story = { key: null, text: '', source: '', busy: false };
  const r1 = (v, d = 1) => +Number(v).toFixed(d);
  // facts of the finished run: built by the shared harness so the server, the browser model and eval/ see the same data
  function runFacts() { return window.EcoHarness.buildFacts({ sim, base, scenarios, D, label }); }

  function mdToHtml(md) {
    const esc = md.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = (x) => x.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/_(\([^_]+\))_/g, '<i>$1</i>').replace(/(^|\s)_([^_\n]+)_(?=\s|$)/g, '$1<i>$2</i>');
    let html = '', inList = false;
    for (const line of esc.split('\n')) {
      const t = line.trim();
      if (/^[-*] /.test(t)) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${inline(t.slice(2))}</li>`; continue; }
      if (inList) { html += '</ul>'; inList = false; }
      if (/^#{1,4} /.test(t)) html += `<h4>${inline(t.replace(/^#+ /, ''))}</h4>`;
      else if (t) html += `<p>${inline(t)}</p>`;
    }
    return html + (inList ? '</ul>' : '');
  }

  function offlineStory(f) {
    const U = f.decade_totals.US, C = f.decade_totals.CA, out = [];
    const lead = U.real_gdp_per_person_10y_pct >= C.real_gdp_per_person_10y_pct ? 'Liberty Falls' : 'Maple Ridge';
    out.push(`**${lead}** came out ahead on living standards: real GDP per person grew **${U.real_gdp_per_person_10y_pct}%** in Liberty Falls versus **${C.real_gdp_per_person_10y_pct}%** in Maple Ridge (total real GDP ${U.real_gdp_10y_pct}% vs ${C.real_gdp_10y_pct}%).`);
    out.push(`### ${D.T0}–${D.TP - 1}: history`);
    const a = f.annual, hi = (k, c) => a.reduce((b, r) => (r[c][k] > b[c][k] ? r : b), a[0]);
    const pk = hi('cpi_pct', 'US');
    out.push(`Inflation peaked in ${pk.year} at **${pk.US.cpi_pct}%** in the U.S. and ${pk.CA.cpi_pct}% in Canada. Central banks pushed rates to ${pk.US.policy_rate_pct}% and ${pk.CA.policy_rate_pct}%. Oil ranged from $${f.oil_range.min} to $${f.oil_range.max} (peak ${f.oil_range.max_date}).`);
    const proj = f.newsfeed.filter((e) => e.type !== 'historical');
    if (proj.length) { out.push(`### ${D.TP}–${D.END - 1}: the projection`); proj.slice(0, 10).forEach((e) => out.push(`- **${e.date}**${e.type === 'USER_SCENARIO' ? ' (your scenario)' : ''}: ${e.text}`)); }
    if (f.biggest_deviations_from_baseline) {
      out.push('### What your scenarios changed');
      const d = f.biggest_deviations_from_baseline, row = (k, n) => `- ${n}: peak **${d[k].peak > 0 ? '+' : ''}${d[k].peak} ${d[k].unit}** in ${d[k].peak_date}, ${d[k].at_end > 0 ? '+' : ''}${d[k].at_end} at the end`;
      out.push(row('WTI_oil', 'Oil'), row('US_real_gdp', 'U.S. real GDP'), row('CA_real_gdp', 'Canada real GDP'), row('US_unemployment', 'U.S. unemployment'), row('CA_unemployment', 'Canada unemployment'), row('US_inflation', 'U.S. inflation'), row('US_policy_rate', 'Fed rate'), row('CA_tax_revenue', 'Canada tax revenue'));
    }
    out.push('### The scorecard', `- Stocks: S&P ${U.stock_total_return_pct}% vs TSX ${C.stock_total_return_pct}% total return`, `- Prices: +${U.price_level_10y_pct}% vs +${C.price_level_10y_pct}%`, `- Unemployment at the end: ${U.unemployment_end_pct}% vs ${C.unemployment_end_pct}%`, `- Debt/GDP: ${U.debt_pct_gdp_end}% vs ${C.debt_pct_gdp_end}%`);
    out.push('_(Template report. Turn on the in-browser AI, or run the Node server with Ollama, for an AI-written narrative.)_');
    return out.join('\n\n');
  }

  async function writeStory(force) {
    const key = `${sim.seed}|${scenarios.map((x) => x.id).join(',')}|${sim.m}`;
    const show = () => { const b = $('storyBody'); if (b) { b.innerHTML = mdToHtml(story.text) + (story.busy ? '<span class="cursor">▍</span>' : ''); } const s = $('storySrc'); if (s) s.textContent = story.source; };
    if (!force && story.key === key && (story.text || story.busy)) { show(); return; }
    const token = Symbol(); story = { key, text: '', source: 'The AI is writing…', busy: true, token };
    show();
    const facts = runFacts();
    const append = (t) => { if (story.token !== token) throw new Error('superseded'); story.text += t; show(); };
    try {
      await serverCheck;
      if (serverAI) {
        const r = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ facts }) });
        if (!r.ok || !r.body) throw new Error((await r.json().catch(() => ({}))).error || 'HTTP ' + r.status);
        const reader = r.body.getReader(), dec = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          append(dec.decode(value, { stream: true }));
        }
        story.source = 'written by a local AI model from this run’s data';
      } else if (useBrowserAI()) {
        await WL.report(facts, append, aiProgress);
        renderAiBar();
        story.source = 'written by an AI model running in your browser from this run’s data';
      } else throw new Error('no AI');
    } catch (e) {
      if (story.token !== token) return; // superseded
      renderAiBar();
      story.text = offlineStory(facts);
      story.source = `template report (${e.message === 'no AI' ? 'turn on the AI above the scenario box for a written narrative' : 'AI unavailable: ' + e.message})`;
    }
    story.busy = false; show();
  }

  // ---------- controls ----------
  function updateBtn() {
    $('btnReport').disabled = !sim.done; $('btnStart').textContent = running ? '⏸ Pause' : sim.done ? '▶ Replay' : sim.m > 0 ? '▶ Resume' : '▶ Start'; }
  const seedVal = () => Number($('seed').value) || 2021;
  const interventions = () => scenarios.flatMap((sc) => sc.plan.events.map((e) => ({ ...e, label: e.label || sc.plan.title })));
  function stepBoth() { sim.stepMonth(); base.stepMonth(); }
  // rebuild the scenario run and the baseline, then fast-forward both to `toMonth`
  function rebuild(toMonth, quiet) {
    acc = 0; newsShown = 0; annualShown = 0; summaryShown = !!quiet;
    sim = new Sim(seedVal(), interventions());
    base = new Sim(seedVal(), []);
    stepBoth();
    while (sim.m < toMonth && !sim.done) stepBoth();
    $('news').innerHTML = '';
    buildAnnualHeader(); buildStocks();
    render(); updateBtn();
  }
  function reset() { running = false; rebuild(0); }
  function start() { if (sim.done) reset(); running = true; lastT = performance.now(); updateBtn(); render(); }
  $('btnStart').onclick = () => { if (running) { running = false; updateBtn(); render(); } else start(); };
  $('btnReset').onclick = reset;
  $('btnReport').onclick = () => { if (sim.m > 12) showSummary(); };
  $('btnSkip').onclick = () => { while (!sim.done) stepBoth(); running = false; render(); updateBtn(); };
  $('btnDice').onclick = () => { $('seed').value = Math.floor(Math.random() * 99999); reset(); };
  $('seed').onchange = () => { syncUrl(); reset(); };
  // ---------- simulated period ----------
  function syncUrl() {
    const q = new URLSearchParams(location.search);
    const def = D.T0 === 2021 && D.TP === 2026 && D.END === 2031;
    for (const [k, v] of [['start', D.T0], ['takeover', D.TP], ['end', D.END]]) def ? q.delete(k) : q.set(k, v);
    D.KNOWN ? q.set('known', '1') : q.delete('known');
    seedVal() === 2021 ? q.delete('seed') : q.set('seed', seedVal());
    const qs = q.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }
  function fillPeriod() {
    const opts = (a, b, v) => { let h = ''; for (let y = a; y <= b; y++) h += `<option value="${y}"${y === v ? ' selected' : ''}>${y}</option>`; return h; };
    $('pStart').innerHTML = opts(PERIOD_LIMITS.start[0], PERIOD_LIMITS.start[1], D.T0);
    $('pTake').innerHTML = opts(D.T0 + 1, PERIOD_LIMITS.takeover[1], D.TP);
    $('pEnd').innerHTML = opts(D.TP + 1, PERIOD_LIMITS.end[1], D.END);
    $('pKnown').checked = !!D.KNOWN;
  }
  function changePeriod() {
    let start = +$('pStart').value, takeover = +$('pTake').value, end = +$('pEnd').value;
    takeover = Math.min(PERIOD_LIMITS.takeover[1], Math.max(takeover, start + 1));
    end = Math.min(PERIOD_LIMITS.end[1], Math.max(end, takeover + 1));
    setPeriod({ start, takeover, end, known: $('pKnown').checked });
    fillPeriod(); drawTimeline(); syncUrl();
    charts.forEach((c) => c.setRange(D.T0, D.END, D.TP));
    reset();
  }
  fillPeriod();
  ['pStart', 'pTake', 'pEnd', 'pKnown'].forEach((id) => { $(id).onchange = changePeriod; });
  $('modalX').onclick = () => $('modal').classList.add('hidden');
  document.querySelectorAll('#speed button').forEach((b) => b.onclick = () => {
    speed = Number(b.dataset.s);
    document.querySelectorAll('#speed button').forEach((x) => x.classList.toggle('on', x === b));
  });
  document.addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target.tagName !== 'INPUT') { e.preventDefault(); $('btnStart').click(); } });
  let rT; window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { charts.forEach((c) => c.resize()); map.resize(); }, 120); });

  function loop(now) {
    const dt = Math.min(250, now - lastT); lastT = now;
    if (running && !sim.done) {
      acc += dt * speed;
      let stepped = false;
      while (acc >= MS_PER_MONTH && !sim.done) { stepBoth(); acc -= MS_PER_MONTH; stepped = true; }
      if (sim.done) { running = false; updateBtn(); }
      if (stepped) render();
    }
    requestAnimationFrame(loop);
  }
  reset();
  requestAnimationFrame(loop);
})();
