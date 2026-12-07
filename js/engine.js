/* EcoSim v1 — simulation engine.
 * Monthly, two-town macro model. The period is configurable with setPeriod({start, takeover, end}):
 *   - start (Jan, 1996–2021) .. takeover: macro drivers follow published history (data.js, actuals.js)
 *   - takeover (Jan, default 2026) onward: endogenous projection (IS curve, Phillips curve, Okun's law,
 *     Taylor rule, term structure, commodity/FX processes, equity GBM, random shocks)
 *   - Each town: 18 sectors, employment, wages, profits, taxes, government budget & debt,
 *     household balance sheet, trade, and money flows between sectors of the economy.
 */
(function (global) {
  const D = global.ECO_DATA || require('./data.js');

  // ---------- utilities ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function makeRng(seed) {
    const u = mulberry32(seed >>> 0);
    let spare = null;
    return {
      u,
      n() {
        if (spare !== null) { const s = spare; spare = null; return s; }
        let a, b, s;
        do { a = u() * 2 - 1; b = u() * 2 - 1; s = a * a + b * b; } while (s >= 1 || s === 0);
        const k = Math.sqrt(-2 * Math.log(s) / s);
        spare = b * k; return a * k;
      },
    };
  }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function lin(keys, t) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0] + 1e-9) {
        const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
        return v0 + (v1 - v0) * (t - t0) / (t1 - t0);
      }
    }
    return keys[keys.length - 1][1];
  }
  function stepv(keys, t) {
    let v = keys[0][1];
    for (const [kt, kv] of keys) { if (kt <= t + 1e-6) v = kv; else break; }
    return v;
  }
  // ---------- simulated period ----------
  // start: first simulated year (Jan). takeover: first projected year (Jan); before it the drivers follow history.
  // end: the run stops at Jan of this year. The default 2021 → 2026 → 2031 is the calibrated setup.
  const PERIOD_LIMITS = { start: [1996, 2021], takeover: [1997, 2026], end: [1998, 2031] };
  function setPeriod(o = {}) {
    const start = Math.round(o.start ?? 2021), takeover = Math.round(o.takeover ?? 2026), end = Math.round(o.end ?? 2031);
    if (!(start >= PERIOD_LIMITS.start[0] && start <= PERIOD_LIMITS.start[1])) throw new Error(`start must be ${PERIOD_LIMITS.start.join('–')}`);
    if (!(takeover > start && takeover <= PERIOD_LIMITS.takeover[1])) throw new Error(`takeover must be after start and at most ${PERIOD_LIMITS.takeover[1]}`);
    if (!(end > takeover && end <= PERIOD_LIMITS.end[1])) throw new Error(`end must be after takeover and at most ${PERIOD_LIMITS.end[1]}`);
    D.T0 = start; D.TP = takeover; D.END = end; D.KNOWN = !!o.known;
    D.HIST_MONTHS = (takeover - start) * 12; D.MONTHS = (end - start) * 12;
    return getPeriod();
  }
  const getPeriod = () => ({ start: D.T0, takeover: D.TP, end: D.END, known: !!D.KNOWN, histMonths: D.HIST_MONTHS, months: D.MONTHS });
  const isDefaultPeriod = () => D.TP === 2026;

  // Values the projection is anchored to at the takeover date. For the calibrated 2026 takeover these are the
  // hand-set constants. For any other takeover they are read from the data just before it, so a backtest never
  // uses information from after the takeover.
  function anchorsAt() {
    const tl = D.TP - 1 / 12; // last historical month
    const avg = (keys, n) => { let a = 0; for (let k = 0; k < n; k++) a += lin(keys, tl - k / 12); return a / n; };
    const avgS = (keys, n) => { let a = 0; for (let k = 0; k < n; k++) a += stepv(keys, tl - k / 12); return a / n; };
    // exchange-rate anchors: 3-month averages before the takeover (the FX equation works in changes from these)
    const fxA = { fx0: avg(D.fx, 3), wti0: avg(D.wti, 3), usd0: avg(D.usd, 3) };
    // normal ("non-inflationary") unemployment: halfway between the long-run value in DATA.towns and the average
    // over the ten years before the takeover (only months with data), so it drifts with the labour market of the
    // time, e.g. near 8% in 1990s Canada, without chasing every recession
    const uAvg = (keys) => { let a = 0, n = 0; for (let k = 0; k < 120; k++) { const t = tl - k / 12; if (t >= keys[0][0]) { a += lin(keys, t); n++; } } return n ? a / n : null; };
    const nairuOf = (c) => { const u = uAvg(D.unemp[c]); const w = D.towns[c].nairuRecent || 0; return u === null ? D.towns[c].nairu : (1 - w) * D.towns[c].nairu + w * u; };
    fxA.nairu = { US: nairuOf('US'), CA: nairuOf('CA') };
    if (isDefaultPeriod()) {
      return { ...fxA, oil: 66, wcsDisc: -11.5, metals: 150, ag: 114, wtiRef: 62, wcsRef: 47, wtiSec: 70, wcsSec: 55,
        tariffBase: 2.4, caTariffPass: 0.05, spend: { US: 33.8, CA: 41.5 }, saving: { US: 4.7, CA: 5.5 }, xShare: { US: 10.6, CA: 31 }, mShare: { US: 13.8, CA: 32.5 },
        wcsX: 46, tariff0: { US: 11, CA: 1.3 }, bilUS: 0.155, usTariffTarget: 11, caBilTarget: 0.69, popFrozen: false };
    }
    const wti12 = avg(D.wti, 12), disc12 = avg(D.wcsDisc, 12);
    return {
      oil: wti12, wcsDisc: disc12, metals: avg(D.metals, 12), ag: avg(D.ag, 12),
      ...fxA,
      wtiRef: wti12, wcsRef: wti12 + disc12, wtiSec: wti12, wcsSec: wti12 + disc12,
      tariffBase: lin(D.tariff.US, tl), caTariffPass: 0,
      spend: { US: lin(D.govSpend.US, tl), CA: lin(D.govSpend.CA, tl) }, saving: { US: lin(D.saving.US, tl), CA: lin(D.saving.CA, tl) },
      xShare: { US: lin(D.exports.US, tl), CA: lin(D.exports.CA, tl) }, mShare: { US: lin(D.imports.US, tl), CA: lin(D.imports.CA, tl) },
      wcsX: wti12 + disc12, tariff0: { US: lin(D.tariff.US, tl), CA: lin(D.tariff.CA, tl) }, bilUS: lin(D.bilateral.US, tl),
      usTariffTarget: lin(D.tariff.US, tl), caBilTarget: lin(D.bilateral.CA, tl), popFrozen: true,
    };
  }

  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function label(m) { return MONTH_NAMES[m % 12] + ' ' + (D.T0 + Math.floor(m / 12)); }

  // 2020 index levels for year-over-year calculations in 2021
  const SPX_2020 = [3230, 3225, 2954, 2585, 2912, 3044, 3100, 3271, 3500, 3363, 3270, 3622];
  const TSX_2020 = [17063, 17318, 16263, 13379, 14781, 15193, 15515, 16169, 16514, 16121, 15581, 17190];

  function histGrowth(c, m) {
    const y = D.T0 + Math.floor(m / 12);
    const q = Math.floor((((m % 12) + 12) % 12) / 3);
    return D.gdpQ[c][y][q];
  }


  // Town levels at the start year. D.towns holds Jan 2021 levels; for an earlier start they are backcast with the
  // same history data the engine replays (population growth, real growth, inflation, house prices, stock indices).
  function startLevels(id) {
    const cfg = D.towns[id];
    if (D.T0 === 2021) return cfg;
    let pop = 1, nom = 1, home = 1;
    for (let k = 0; k < (2021 - D.T0) * 12; k++) {
      const t = D.T0 + k / 12, y = Math.floor(t), q = Math.floor(((k % 12)) / 3);
      pop *= (1 + lin(D.popGrowth[id], t) / 100) ** (1 / 12);
      nom *= ((1 + D.gdpQ[id][y][q] / 100) * (1 + lin(D.cpi[id], t) / 100)) ** (1 / 12);
      home *= (1 + lin(D.hpi[id], t) / 100) ** (1 / 12);
    }
    const eq = lin(id === 'US' ? D.spx : D.tsx, 2021) / lin(id === 'US' ? D.spx : D.tsx, D.T0);
    const perCap = nom / pop;
    const hh = {};
    for (const k in cfg.hh) hh[k] = cfg.hh[k] / (k === 'realEstate' ? home : k === 'equities' ? eq : perCap);
    return { ...cfg, pop0: cfg.pop0 / pop, gdpPerCap0: cfg.gdpPerCap0 / perCap, homePrice0: cfg.homePrice0 / home, debt0: lin(D.debtRatio[id], D.T0), hh };
  }

  // ---------- scenario (user intervention) helpers ----------
  function zeroDev() { return { gap: 0, infl: 0, policy: 0, u: 0, y10: 0, hpi: 0 }; }
  function emptyTx() {
    const z = () => ({ sector: {}, infl: 0, lostX: 0, customs: 0 });
    return { US: z(), CA: z(), cut: { US: {}, CA: {} }, cutAvg: { US: 0, CA: 0 } };
  }
  function monthIndex(str) {
    const mm = /^(\d{4})(?:-(\d{1,2}))?/.exec(String(str || ''));
    if (!mm) return null;
    return (Number(mm[1]) - D.T0) * 12 + (mm[2] ? Number(mm[2]) - 1 : 0);
  }
  function compileInterventions(list) {
    return list.map((ev, i) => {
      let from = monthIndex(ev.start);
      if (from === null) from = ev.fromM ?? 0;
      from = clamp(from, 0, D.MONTHS - 1);
      const months = Number(ev.months) || 0;
      return { ...ev, id: i, from, to: months > 0 ? from + Math.round(months) : Infinity, ramp: Math.max(1, Math.round(Number(ev.ramp) || 1)), value: Number(ev.value) || 0 };
    });
  }
  function envelope(ev, m) {
    if (m < ev.from) return 0;
    if (m < ev.to) return Math.min(1, (m - ev.from + 1) / ev.ramp);
    const peak = Math.min(1, (ev.to - ev.from) / ev.ramp);
    return Math.max(0, peak * (1 - (m - ev.to + 1) / ev.ramp));
  }
  const townOk = (ev, c) => c === 'both' || ev.town === 'both' || ev.town === c || !ev.town;

  // ---------- simulation ----------
  class Sim {
    constructor(seed, interventions) {
      this.seed = seed;
      // independent random streams so a scenario run and its baseline share the same luck
      this.rng = makeRng(seed);
      this.rngEv = makeRng((seed ^ 0x9e3779b9) >>> 0);
      this.rngSec = makeRng(seed + 101);
      this.rngCo = makeRng(seed + 202);
      this.rngX = makeRng(seed + 303);
      this.iv = compileInterventions(interventions || []);
      this.dev = { US: zeroDev(), CA: zeroDev() };
      this.userAgg = { US: 0, CA: 0 };
      this.userSup = { US: 0, CA: 0 }; // permanent sector shocks = productivity (raise potential, not demand)
      this.jobsU = { US: 0, CA: 0 };   // unemployment from automation / job displacement, reabsorbed over time
      this.jobsPrev = { US: {}, CA: {} };
      // automation: cumulative share of jobs automated away, and the slice of GDP that moves from wages to profits
      this.autoCum = { US: 0, CA: 0 }; this.autoShift = { US: 0, CA: 0 }; this.autoShiftPrev = { US: 0, CA: 0 };
      this.tx = emptyTx();
      this.lnOilMultPrev = 0;
      this.oilEma = 0; this.oilTrans = 0; // scenario oil: growth effect comes from the *change* in price, fading over ~18 months
      this.m = -1;               // last computed month
      this.done = false;
      this.events = [];
      this.effects = [];         // active projected shocks
      this.fired = {};
      this.annual = [];
      this.G = { hist: { wti: [], wcs: [], fx: [], metals: [], ag: [], usd: [] } };
      this.macro = {};
      this.cyc = { US: 0, CA: 0 };
      this.gap = { US: 0, CA: 0 };
      this.A = anchorsAt();
      this.usTariffTarget = this.A.usTariffTarget;
      this.caBilTarget = this.A.caBilTarget;
      this.T = { US: this.initTown('US'), CA: this.initTown('CA') };
      this.companies = D.companies.map((c) => ({ ...c, price: c.p0, hist: [], yearOpen: c.p0 }));
    }

    initTown(id) {
      const cfg = startLevels(id);
      const N0 = cfg.pop0 * cfg.gdpPerCap0;
      const sumG = D.sectors.reduce((a, s) => a + s.gdp[id], 0);
      const sumE = D.sectors.reduce((a, s) => a + s.emp[id], 0);
      const T = {
        id, cfg, N0,
        pop: cfg.pop0, cpi: 1, hpi: 1,
        sectors: D.sectors.map((s) => ({
          def: s, key: s.key, name: s.name, icon: s.icon,
          base: N0 * s.gdp[id] / sumG, empShare: s.emp[id] / sumE,
          R: 1, P: 1, nominal: 0, prevNominal: 0, yearAgoNominal: [], realHist: [], emp: 0,
        })),
        debt: cfg.debt0 * N0, effRate: cfg.effRate0, mortEff: id === 'US' ? 3.6 : 3.0,
        hh: {}, eqIdx: 0, eqPrev: 0, eqTR: 100, bondTR: 100, y10Prev: null,
        realPre: [], nomPre: [], hpiHist: [],
        hist: {
          N: [], Nusd: [], real: [], realYoY: [], infl: [], u: [], policy: [], y10: [], mort: [],
          eq: [], eqTR: [], bondTR: [], rev: [], revUsd: [], bal: [], debt: [], home: [], homeUsd: [],
          pop: [], gdpPc: [], gdpPcUsd: [], nwPc: [], wage: [], emp: [], wageBill: [], profits: [], laborTax: [], corpTax: [], C: [],
        },
      };
      for (const k in cfg.hh) T.hh[k] = cfg.hh[k] * cfg.pop0;
      // reconstruct 2020 real & nominal GDP backwards for YoY comparisons
      let r = 1, n = 1;
      for (let j = 0; j > -12; j--) {
        const g = (1 + histGrowth(id, j) / 100) ** (1 / 12);
        const p = (1 + lin(D.cpi[id], D.T0 + j / 12) / 100) ** (1 / 12);
        r /= g; n /= g * p;
        T.realPre.unshift(r); T.nomPre.unshift(n);
      }
      return T;
    }

    // ---------------- projected shocks ----------------
    eff(m, c, type, sector) {
      let v = 0;
      for (const e of this.effects) {
        if (m >= e.from && m < e.to && (e.c === c || e.c === 'both') && e.type === type && (!sector || e.sector === sector)) v += e.val;
      }
      return v;
    }
    addEffect(from, dur, c, type, val, sector) { this.effects.push({ from, to: from + dur, c, type, val, sector }); }
    news(m, town, text, proj) { this.events.push({ m, town, text, proj: !!proj, label: label(m) }); }

    // events-aware backtest: announce the critical events after the takeover
    knownEvents(m, t) {
      const absM = D.T0 * 12 + m;
      for (const c of D.critical) if (c.from && absM === c.from[0] * 12 + (c.from[1] - 1) * 3) this.news(m, 'both', 'Critical event (given to the model): ' + c.text, true);
    }
    // growth hit of a critical event in this month (annualized pp), from published GDP in the event's quarters
    criticalG(m, c) {
      if (!D.KNOWN || m < D.HIST_MONTHS) return 0;
      const t = D.T0 + m / 12, y = Math.floor(t + 1e-9), q = Math.floor(((m % 12) + 1e-9) / 3) + 1;
      for (const e of D.critical) {
        if (!e.from) continue;
        const k = y * 4 + q, k0 = e.from[0] * 4 + e.from[1], k1 = e.to[0] * 4 + e.to[1];
        if (k >= k0 && k <= k1) return D.gdpQ[c][y][q - 1] - D.trendGrowth[c];
        const after = t - (e.to[0] + e.to[1] / 4); // years since the event ended
        if (e.drag && after >= 0 && after < e.dragYears) return e.drag[c] * (1 - after / e.dragYears);
      }
      return 0;
    }

    // extra inflation from a critical supply event in this month (pp), events-aware backtests only
    criticalInfl(m, c) {
      if (!D.KNOWN || m < D.HIST_MONTHS) return 0;
      const t = D.T0 + m / 12;
      let v = 0;
      for (const e of D.critical) if (e.infl) v += lin(e.infl[c], t);
      return v;
    }

    rollProjectedEvents(m) {
      const pool = Array.from({ length: 12 }, () => this.rngEv.u());
      let pi = 0;
      const r = () => pool[pi++ % pool.length];
      const US = this.macro.US, CA = this.macro.CA;
      const abs = (y, mo) => (y - D.T0) * 12 + mo - 1; // month index of a calendar date
      // Scheduled: CUSMA joint review, July 2026
      if (m === abs(2026, 7)) {
        if (r() < 0.55) {
          this.news(m, 'both', 'CUSMA joint review: agreement extended with revisions. US eases tariffs on Canada and business confidence recovers.', true);
          this.usTariffTarget = 7.5; this.caBilTarget = 0.72;
          this.addEffect(m, 12, 'CA', 'g', 0.6); this.addEffect(m, 2, 'CA', 'eq', 0.02);
          this.addEffect(m, 12, 'CA', 'sector', 8, 'auto'); this.addEffect(m, 12, 'CA', 'sector', 5, 'mining');
        } else {
          this.news(m, 'both', 'CUSMA review stalls and moves to annual reviews. Uncertainty weighs on Canadian investment.', true);
          this.usTariffTarget = 12; this.caBilTarget = 0.66;
          this.addEffect(m, 18, 'CA', 'g', -0.5); this.addEffect(m, 2, 'CA', 'eq', -0.025);
          this.addEffect(m, 18, 'CA', 'sector', -6, 'auto');
        }
      }
      if (m === abs(2026, 11)) this.news(m, 'US', 'US midterm elections. Fiscal policy outlook stays mostly unchanged.', true);

      // Recession (US-led), at most once
      const cooldown = !this.fired.recession;
      let pRec = 0.0045 + (US.y10 < US.policy ? 0.003 : 0) + (this.eqYoY('US') > 0.25 ? 0.002 : 0);
      if (cooldown && m >= D.HIST_MONTHS + 3 && r() < pRec) {
        this.fired.recession = m;
        const dur = 6 + Math.floor(r() * 5);
        this.news(m, 'US', `US recession begins: credit tightens, layoffs rise and earnings fall. Expected to last ~${dur} months.`, true);
        this.addEffect(m, dur, 'US', 'g', -5.0); this.addEffect(m + dur, 8, 'US', 'g', 1.5);
        this.addEffect(m, 4, 'US', 'eq', -0.065); this.addEffect(m + dur - 2, 6, 'US', 'eq', 0.03);
        this.addEffect(m, 3, 'both', 'oil', -0.09);
        this.addEffect(m, dur, 'US', 'hpi', -5);
        if (r() < 0.85) {
          this.news(m + 1, 'CA', 'US downturn spills over: Canadian exports and commodity prices slide into recession.', true);
          this.addEffect(m + 1, dur, 'CA', 'g', -4.2); this.addEffect(m + 1 + dur, 8, 'CA', 'g', 1.3);
          this.addEffect(m + 1, 4, 'CA', 'eq', -0.055); this.addEffect(m + dur - 1, 6, 'CA', 'eq', 0.025);
          this.addEffect(m + 1, dur, 'CA', 'hpi', -6);
        }
        this.addEffect(m, dur, 'both', 'sector', -10, 'constr'); this.addEffect(m, dur, 'both', 'sector', -12, 'auto');
        this.addEffect(m, dur, 'both', 'sector', -6, 'hosp');
      }
      // Geopolitical oil shock
      if (!this.fired.oil && m >= D.HIST_MONTHS + 1 && r() < 0.003) {
        this.fired.oil = m;
        this.news(m, 'both', 'Middle East supply disruption: oil jumps ~35%. Alberta gains while US consumers pay more at the pump.', true);
        this.addEffect(m, 2, 'both', 'oil', 0.15); this.addEffect(m + 4, 8, 'both', 'oil', -0.035);
      }
      // AI productivity surge
      if (!this.fired.ai && m >= D.HIST_MONTHS + 1 && r() < 0.0025) {
        this.fired.ai = m;
        this.news(m, 'US', 'AI productivity gains show up in the data. Tech earnings surge and potential growth improves.', true);
        this.addEffect(m, 36, 'US', 'gpot', 0.35); this.addEffect(m, 36, 'CA', 'gpot', 0.15);
        this.addEffect(m, 24, 'US', 'sector', 5, 'tech'); this.addEffect(m, 3, 'US', 'eq', 0.025);
      }
      // AI bubble correction
      if (!this.fired.aiBust && m >= D.HIST_MONTHS + 4 && this.eqYoY('US') > 0.18 && r() < 0.004) {
        this.fired.aiBust = m;
        this.news(m, 'US', 'AI capex bubble deflates. Tech valuations fall sharply and data-center building slows.', true);
        this.addEffect(m, 3, 'US', 'eq', -0.07); this.addEffect(m, 3, 'CA', 'eq', -0.035);
        this.addEffect(m, 12, 'US', 'sector', -10, 'tech'); this.addEffect(m, 12, 'US', 'sector', -4, 'util');
        this.addEffect(m, 9, 'US', 'g', -1.0);
      }
      // Commodity supercycle (metals)
      if (!this.fired.metals && m >= D.HIST_MONTHS + 1 && r() < 0.003) {
        this.fired.metals = m;
        this.news(m, 'CA', 'Commodity supercycle: copper and gold surge on electrification demand. Canadian miners boom.', true);
        this.addEffect(m, 6, 'both', 'metals', 0.04); this.addEffect(m, 18, 'CA', 'sector', 6, 'mining');
        this.addEffect(m, 3, 'CA', 'eq', 0.015);
      }
      // Canadian housing correction
      if (!this.fired.cahouse && m >= D.HIST_MONTHS + 1 && CA.mort > 4.6 && r() < 0.0025) {
        this.fired.cahouse = m;
        this.news(m, 'CA', 'Canadian housing correction: mortgage renewals at higher rates squeeze buyers and prices slide.', true);
        this.addEffect(m, 12, 'CA', 'hpi', -7); this.addEffect(m, 9, 'CA', 'g', -1.2);
        this.addEffect(m, 12, 'CA', 'sector', -8, 'constr'); this.addEffect(m, 12, 'CA', 'sector', -3, 're');
      }
      // Major Canadian energy project approved
      if (!this.fired.cproj && m >= D.HIST_MONTHS + 2 && r() < 0.004) {
        this.fired.cproj = m;
        this.news(m, 'CA', 'Ottawa fast-tracks a major pipeline/LNG project as a "nation-building" investment. Construction ramps up.', true);
        this.addEffect(m, 30, 'CA', 'sector', 5, 'constr'); this.addEffect(m + 18, 30, 'CA', 'sector', 6, 'oil');
        this.addEffect(m, 24, 'CA', 'g', 0.25);
      }
      // Generic periodic macro commentary
      if (m > D.HIST_MONTHS && m % 12 === 0) {
        const y = D.T0 + m / 12 - 1;
        const a = this.annual[this.annual.length - 1];
        if (a) this.news(m, 'both', `${y} in review: US real GDP ${fmtPct(a.US.realG)}, Canada ${fmtPct(a.CA.realG)}. Inflation ${a.US.infl.toFixed(1)}% vs ${a.CA.infl.toFixed(1)}%.`, true);
      }
    }

    eqYoY(c) {
      const h = this.T[c].hist.eq;
      if (h.length < 13) return 0;
      return h[h.length - 1] / h[h.length - 13] - 1;
    }

    // ---------------- macro drivers ----------------
    globalStep(m, t) {
      const G = this.G, rng = this.rng;
      const prevWti = G.wti;
      if (m < D.HIST_MONTHS) {
        G.wtiCore = lin(D.wti, t); G.wcsDisc = lin(D.wcsDisc, t); G.fxCore = lin(D.fx, t);
        G.metalsCore = lin(D.metals, t); G.agCore = lin(D.ag, t); G.usd = lin(D.usd, t);
      } else {
        const yrs = t - D.TP, A = this.A;
        if (D.KNOWN) {
          // events-aware backtest: world prices and the world dollar follow what actually happened
          G.wtiCore = lin(D.known.wti, t); G.wcsDisc = lin(D.wcsDisc, t);
          G.metalsCore = lin(D.known.metals, t); G.agCore = lin(D.known.ag, t); G.usd = lin(D.usd, t);
        } else {
          const lnW = Math.log(G.wtiCore);
          G.wtiCore = Math.exp(lnW + 0.06 * (Math.log(A.oil * 1.02 ** yrs) - lnW) + 0.085 * rng.n() + this.eff(m, 'both', 'oil'));
          G.wcsDisc += 0.2 * (A.wcsDisc - G.wcsDisc) + 0.8 * rng.n();
          const lnM = Math.log(G.metalsCore);
          G.metalsCore = Math.exp(lnM + 0.04 * (Math.log(A.metals * 1.025 ** yrs) - lnM) + 0.045 * rng.n() + this.eff(m, 'both', 'metals'));
          G.agCore = Math.exp(Math.log(G.agCore) + 0.05 * (Math.log(A.ag * 1.02 ** yrs) - Math.log(G.agCore)) + 0.03 * rng.n());
          // the US dollar against other major currencies: a random walk (no forecastable direction), gently held
          // near its level at the takeover so runs stay plausible over a decade
          G.usd = Math.exp(Math.log(G.usd) + 0.01 * (Math.log(A.usd0) - Math.log(G.usd)) + 0.016 * rng.n());
        }
        // USD/CAD (fitted on 2006–2026 data and confirmed on 1996–2005, see docs/BACKTEST.md): the loonie follows
        // the US dollar's moves against other currencies (70% pass-through) and strengthens when oil rises (-0.10
        // in logs); it closes 60% of the gap each month. US tariffs on Canadian goods also weaken it (+0.3% per
        // point of the average tariff rate). The model's own US–Canada interest-rate gap is left out: its effect
        // changed sign between decades and the simulated gap made every backtest decade worse. A rate change the
        // user imposes in a scenario still moves the loonie (+4% per point of extra Fed–BoC gap).
        const lnFair = Math.log(A.fx0) + 0.7 * Math.log(G.usd / A.usd0) - 0.1 * Math.log(prevWti / A.wti0)
          + 0.003 * (this.macro.US.tariff - A.tariff0.US) + 0.04 * (this.userPolicy(m, 'US') - this.userPolicy(m, 'CA'));
        G.fxCore = Math.exp(Math.log(G.fxCore) + 0.6 * (lnFair - Math.log(G.fxCore)) + 0.006 * rng.n());
      }
      // user scenario levels on top of the baseline paths
      G.wti = Math.max(5, this.uLevel(m, 'both', 'oil', G.wtiCore));
      G.fx = Math.max(0.8, this.uLevel(m, 'both', 'fx', G.fxCore));
      const prevMet = G.metals;
      G.metals = this.uLevel(m, 'both', 'metals', G.metalsCore);
      G.ag = this.uLevel(m, 'both', 'ag', G.agCore);
      G.wcs = Math.max(3, G.wti + G.wcsDisc);
      G.dlnOil = prevWti ? Math.log(G.wti / prevWti) : 0;
      G.dlnMet = prevMet ? Math.log(G.metals / prevMet) : 0;
      G.dlnAg = this.prevAg ? Math.log(G.ag / this.prevAg) : 0; this.prevAg = G.ag;
      // slow (3-year) moving averages of oil prices: economies adapt to a new oil price, so growth responds to oil
      // relative to what it has been recently, not to a fixed reference level
      const lw = Math.log(G.wtiCore), lc = Math.log(Math.max(3, G.wtiCore + G.wcsDisc));
      if (!this.oilSlow) { // start from the three years of history before the run
        const back = (f) => { let a = 0; for (let k = 36; k >= 1; k--) a += f(t - k / 12); return a / 36; };
        this.oilSlow = { wti: back((u) => Math.log(lin(D.wti, u))), wcs: back((u) => Math.log(Math.max(3, lin(D.wti, u) + lin(D.wcsDisc, u)))) };
      }
      this.oilSlow.wti += (lw - this.oilSlow.wti) / 36; this.oilSlow.wcs += (lc - this.oilSlow.wcs) / 36;
      G.lnOilMult = Math.log(G.wti / G.wtiCore);
      this.oilTrans = G.lnOilMult - this.oilEma;
      this.oilEma += this.oilTrans / 18;
    }

    macroStep(m, t) {
      const rng = this.rng;
      const prevUSy10 = this.macro.US ? this.macro.US.y10 : null;
      const z = { US: rng.n(), CA: 0 };
      z.CA = 0.6 * z.US + 0.8 * rng.n();
      const zEqUS = rng.n(), zEqCA = 0.75 * zEqUS + 0.66 * rng.n();

      for (const c of ['US', 'CA']) {
        const p = D.towns[c];
        if (!this.rNow) { this.rNow = {}; this.nairuNow = {}; }
        const rN = this.rNow[c] = p.rN, nairu = this.nairuNow[c] = this.A.nairu[c];
        // after a pre-2026 takeover, population growth is held at its last known rate (later immigration is hindsight)
        const popG = lin(D.popGrowth[c], this.A.popFrozen && !D.KNOWN && m >= D.HIST_MONTHS ? D.TP - 1 / 12 : t);
        // newcomers add to the labour force at once, but spending, housing and hiring catch up over about two years
        if (!this.popDem) this.popDem = {};
        this.popDem[c] = this.popDem[c] === undefined ? popG : this.popDem[c] + (popG - this.popDem[c]) / 24;
        if (m < D.HIST_MONTHS) {
          const mc = {
            gAnn: histGrowth(c, m), infl: lin(D.cpi[c], t), u: lin(D.unemp[c], t),
            policy: stepv(D.policy[c], t), y10: lin(D.y10[c], t), hpiYoY: lin(D.hpi[c], t),
            mortSpread: lin(D.mortSpread[c], t), saving: lin(D.saving[c], t), spend: lin(D.govSpend[c], t),
            xShare: lin(D.exports[c], t), mShare: lin(D.imports[c], t), bil: lin(D.bilateral[c], t),
            tariff: lin(D.tariff[c], t), popG,
            eq: c === 'US' ? lin(D.spx, t) : lin(D.tsx, t),
          };
          mc.gPot = (c === 'US' ? 1.55 + 0.9 * popG : 0.85 + 0.9 * popG) + this.userSup[c];
          const jobsU = this.jobsStep(m, c);
          // scenario deviations from history, propagated through the same channels as the projection model
          const d = this.dev[c], G = this.G;
          const oilCh = (c === 'CA' ? 1.3 : -0.9) * this.oilTrans;
          const autoDemand = -12 * 0.75 * 100 * (this.autoShift[c] - this.autoShiftPrev[c]);
          const shockG = this.userG(m, c) + oilCh + autoDemand;
          const dG = shockG - 0.35 * (d.policy - d.infl) - 0.15 * (d.gap + 50 * this.autoShift[c]);
          d.gap += dG / 12;
          const pass = (c === 'US' ? 3.5 : 3.0) * (G.lnOilMult - this.lnOilMultPrev);
          d.infl += 0.07 * (0 - d.infl) + 0.02 * d.gap + pass;
          d.policy += 0.15 * (1.2 * d.infl + 0.5 * d.gap - d.policy);
          d.u += 0.12 * (-0.5 * d.gap + jobsU - d.u);
          d.y10 += 0.12 * (0.4 * d.policy - d.y10);
          d.hpi += 0.08 * (-1.1 * d.y10 + 0.25 * d.gap + this.uAdd(m, c, 'house_price_growth') - d.hpi);
          mc.gAnn += dG + this.userSup[c];
          mc.infl += d.infl + this.uAdd(m, c, 'inflation') + this.tx[c].infl;
          mc.u = Math.max(2.5, mc.u + d.u + this.uAdd(m, c, 'unemployment'));
          mc.policy = Math.max(0.1, this.uRate(m, c, 'policy_rate', mc.policy + d.policy + this.uAdd(m, c, 'policy_rate')));
          mc.y10 = this.uRate(m, c, 'bond_yield', mc.y10 + d.y10 + this.uAdd(m, c, 'bond_yield'));
          mc.hpiYoY += d.hpi;
          mc.popG = popG + this.uAdd(m, c, 'pop_growth');
          mc.spend += this.uAdd(m, c, 'gov_spending');
          mc.mort = mc.y10 + mc.mortSpread;
          mc.eqCore = mc.eq * Math.exp(0.025 * d.gap) * (1 + 8 * this.autoShift[c]);
          mc.eq = this.uLevel(m, c, 'equities', mc.eqCore);
          this.macro[c] = mc;
          if (m === D.HIST_MONTHS - 1) this.gap[c] = -2 * (mc.u - nairu) * 0.5;
          continue;
        }
        // ---- endogenous projection ----
        const pv = this.macro[c];
        const G = this.G;
        const mc = { ...pv, popG: popG + this.uAdd(m, c, 'pop_growth') };
        const dU = (k) => this.uAdd(m, c, k) - this.uAdd(m - 1, c, k); // step changes of level-type scenario inputs
        const prod = (c === 'US' ? 1.55 : 0.85) + this.eff(m, c, 'gpot');
        mc.gPot = prod + 0.9 * popG + this.userSup[c];
        const jobsU = this.jobsStep(m, c);
        const realRate = pv.policy - pv.infl;
        this.cyc[c] = 0.75 * this.cyc[c] + 0.6 * z[c];
        const coreWcs = G.wcs / Math.exp(G.lnOilMult), coreWti = G.wti / Math.exp(G.lnOilMult);
        const A = this.A;
        const oilEff = (c === 'CA' ? clamp(2.5 * (Math.log(coreWcs) - this.oilSlow.wcs), -3, 3) : clamp(-0.2 * (Math.log(coreWti) - this.oilSlow.wti), -0.5, 0.5))
          + (c === 'CA' ? 1.3 : -0.9) * this.oilTrans;
        const usTariff = this.macro.US.tariff;
        const tariffDrag = c === 'CA' ? -0.06 * (usTariff - A.tariffBase) : -0.03 * (usTariff - A.tariffBase);
        mc.gAnn = mc.gPot - 0.9 * (popG - this.popDem[c]) - (p.isRate ?? 0.35) * (realRate - rN) - 0.15 * (this.gap[c] + 50 * this.autoShift[c]) + oilEff + tariffDrag * 0.6
          + this.eff(m, c, 'g') + this.userG(m, c) + this.criticalG(m, c) + this.cyc[c] - 12 * 0.3 * (jobsU - ((this.jobsUPrev && this.jobsUPrev[c]) || 0))
          - 12 * 0.75 * 100 * (this.autoShift[c] - this.autoShiftPrev[c]); // wages -> retained profits: less consumer spending
        this.gap[c] += (mc.gAnn - mc.gPot) / 12;
        const gap = this.gap[c];
        // Phillips curve with oil, food, supply-shortage & tariff pass-through. The supply part is tracked separately
        // (decaying like the rest of inflation) because central banks look through it.
        const crit = this.criticalInfl(m, c), critPrev = this.criticalInfl(m - 1, c);
        const supplyNow = (c === 'US' ? 3.5 : 3.0) * (G.dlnOil || 0) + 3.0 * (G.dlnAg || 0) + 0.93 * (crit - critPrev) + 0.07 * crit;
        if (!this.supInf) this.supInf = { US: 0, CA: 0 };
        this.supInf[c] = 0.93 * this.supInf[c] + supplyNow;
        const tariffPass = c === 'US' ? 0.03 * (usTariff - A.tariffBase) * Math.exp(-(t - D.TP) / 1.2) : A.caTariffPass * Math.exp(-(t - D.TP) / 1.0);
        mc.infl = pv.infl + 0.07 * (p.piStar + tariffPass - pv.infl) + 0.02 * gap
          + supplyNow + 0.08 * rng.n() + 0.07 * this.uAdd(m, c, 'inflation') + 0.93 * dU('inflation') + (this.tx[c].infl - (this.txPrev ? this.txPrev[c].infl : 0));
        // Okun's law
        // user unemployment shocks and automation displacement shift the level while active (not a one-off blip)
        const uTarget = nairu - 0.5 * gap + this.uAdd(m, c, 'unemployment') + jobsU;
        // layoffs happen fast, hiring back is slow
        mc.u = clamp(pv.u + (uTarget > pv.u ? 0.3 : 0.12) * (uTarget - pv.u) + 0.04 * rng.n() + 0.88 * dU('unemployment'), 2.5, 35);
        // Taylor rule, discrete 25bp moves at ~8 meetings/year
        const coreInfl = mc.infl - tariffPass - this.supInf[c]; // central banks look through one-time tariff and supply effects
        let target = rN + coreInfl + 0.5 * (coreInfl - p.piStar) + 0.5 * gap;
        // Intercept correction (Clements and Hendry, 1998): the gap between the actual policy rate and this rule
        // at the takeover shows how the central bank then saw the neutral rate. Half of it is carried forward,
        // fading with a 3-year time constant (see docs/BACKTEST.md and docs/ECONOMETRICS.md, section 8).
        if (!this.icorr) this.icorr = {};
        if (this.icorr[c] === undefined) this.icorr[c] = pv.policy - target;
        target += 0.5 * this.icorr[c] * Math.exp(-(t - D.TP) / 3);
        if (rng.u() < 0.67) {
          const d = target - pv.policy;
          let move = 0;
          if (d > 2.5) move = 0.75;            // far behind: big hikes (2022)
          else if (d > 1.5) move = 0.5;
          else if (d > 0.35) move = 0.25;
          else if (d < -2 && gap < -2.5) move = Math.max(d, -1.5); // crisis: emergency cuts (2008, 2020)
          else if (d < -1.25 && gap < -1.5) move = -0.5;
          else if (d < -0.35) move = -0.25;
          // forward guidance: once at the floor, no lift-off until unemployment is back near normal and core
          // inflation is at target (the Fed and BoC after 2009 and after 2020)
          const floor = c === 'US' ? 0.1 : 0.25;
          if (move > 0 && pv.policy <= floor + 0.05 && (mc.u > nairu + 0.5 || coreInfl < p.piStar)) move = 0;
          mc.policy = Math.max(floor, pv.policy + move);
        }
        mc.policy = Math.max(0.1, this.uRate(m, c, 'policy_rate', mc.policy + dU('policy_rate')));
        // Long yields (estimated on 1976–1995 data, before any backtest decade; see docs/BACKTEST.md). Ten-year
        // yields behave like a random walk, so they start from the market level at the takeover and move with
        // policy: 0.45 pt per point of policy-rate change in the US; Canada's follows 0.8 of the US 10-year's
        // move plus 0.14 of the Bank of Canada's. They close 12% of the gap each month.
        if (!this.y10A) this.y10A = {};
        if (!this.y10A[c]) this.y10A[c] = { y: pv.y10, p: pv.policy, us: c === 'CA' ? prevUSy10 : null };
        const Y0 = this.y10A[c];
        const y10Tgt = c === 'US' ? Y0.y + 0.45 * (mc.policy - Y0.p)
          : Y0.y + 0.8 * (this.macro.US.y10 - Y0.us) + 0.14 * (mc.policy - Y0.p);
        mc.y10 = pv.y10 + 0.12 * (y10Tgt - pv.y10) + 0.13 * z[c];
        mc.y10 = this.uRate(m, c, 'bond_yield', mc.y10 + dU('bond_yield'));
        mc.mort = mc.y10 + mc.mortSpread;
        // Housing
        const hpiTarget = c === 'US'
          ? 3.8 - 0.9 * (mc.mort - 6.2) + 0.25 * gap
          : 3.0 - 1.1 * (mc.mort - 4.9) + 0.8 * (popG - 0.8) + 0.3 * gap;
        mc.hpiYoY = pv.hpiYoY + 0.08 * (hpiTarget + this.eff(m, c, 'hpi') + this.uAdd(m, c, 'house_price_growth') - pv.hpiYoY) + 0.35 * rng.n();
        // Equities (GBM + shocks + commodities for TSX)
        const mu = p.eqMu / 100, sig = p.eqSig / 100;
        let lr = (mu - 0.5 * sig * sig) / 12 + sig / Math.sqrt(12) * (c === 'US' ? zEqUS : zEqCA) + this.eff(m, c, 'eq');
        if (c === 'CA') lr += 0.2 * (G.dlnOil || 0) + 0.15 * (G.dlnMet || 0);
        // valuation anchor: earnings-driven fair value pulls prices back after crashes/bubbles
        if (!this.eqAnchor) this.eqAnchor = {};
        const core0 = pv.eqCore || pv.eq;
        if (!this.eqAnchor[c]) this.eqAnchor[c] = core0;
        const fair = this.eqAnchor[c] * Math.exp((mu - 0.01) * (t - D.TP)) * (1 + 8 * this.autoShift[c]);
        lr += Math.log((1 + 8 * this.autoShift[c]) / (1 + 8 * this.autoShiftPrev[c]));
        lr += 0.02 * Math.log(fair / core0) + 0.25 * (this.gap[c] - (this.gapPrev ? this.gapPrev[c] : this.gap[c])) / 10;
        mc.eqCore = core0 * Math.exp(lr);
        mc.eq = this.uLevel(m, c, 'equities', mc.eqCore);
        // Household, fiscal, trade behaviour
        const slack = Math.max(0, mc.u - nairu);
        mc.saving = A.saving[c] + 0.4 * slack;
        mc.spend = A.spend[c] + (c === 'CA' ? 0.15 * (t - D.TP) : 0) + 0.4 * (mc.u - nairu) + this.uAdd(m, c, 'gov_spending');
        if (D.KNOWN) {
          // events-aware backtest: fiscal and trade policy follow what governments actually did
          mc.spend = lin(D.govSpend[c], t) + this.uAdd(m, c, 'gov_spending');
          mc.tariff = lin(D.tariff[c], t); mc.xShare = lin(D.exports[c], t); mc.mShare = lin(D.imports[c], t); mc.bil = lin(D.bilateral[c], t);
        } else if (c === 'US') {
          mc.tariff = pv.tariff + 0.08 * (this.usTariffTarget - pv.tariff);
          mc.xShare = A.xShare.US + 0.2 * rng.n() * 0.3; mc.mShare = A.mShare.US - 0.1 * (mc.tariff - A.tariff0.US);
          mc.bil = A.bilUS;
        } else {
          mc.tariff = A.tariff0.CA;
          mc.xShare = A.xShare.CA * (0.78 + 0.22 * G.wcs / A.wcsX) - 0.05 * (usTariff - A.tariff0.US); mc.mShare = A.mShare.CA;
          mc.bil = pv.bil + 0.03 * (this.caBilTarget - pv.bil);
        }
        this.macro[c] = mc;
      }
    }

    // ---------------- town accounting ----------------
    townStep(c, m, t) {
      const T = this.T[c], p = T.cfg, mc = this.macro[c], G = this.G, rng = this.rng;
      const first = m === 0;
      const prevN = T.N || 0;
      if (!first) {
        T.pop *= (1 + mc.popG / 100) ** (1 / 12);
        this.addPendingNodes(c, m);
        T.cpi *= (1 + mc.infl / 100) ** (1 / 12);
        T.hpiPrev = T.hpi;
        T.hpi *= (1 + mc.hpiYoY / 100) ** (1 / 12);
        const gm = (1 + mc.gAnn / 100) ** (1 / 12) - 1;
        const dev = mc.gAnn - (c === 'US' ? 2.0 : 1.7);
        const rGap = mc.policy - mc.infl - this.rNow[c];
        let wsum = 0, msum = 0, uw = 0, usum = 0, ssum = 0;
        const raws = T.sectors.map((s) => {
          const d = s.def;
          if (s.user) return 0;
          let shock = 0;
          for (const sh of D.sectorShocks) if (sh.s === s.key && sh.town === c && t >= sh.from && t < sh.to && sh.from < D.TP) shock += sh.adj;
          shock += this.eff(m, c, 'sector', s.key);
          const us = this.uSectorSplit(m, c, s.key);
          const ushock = us.demand + (this.tx[c].sector[s.key] || 0);
          shock += ushock + us.supply;
          uw += s.base * s.R; usum += s.base * s.R * ushock; ssum += s.base * s.R * us.supply;
          let extra = 0;
          if (s.key === 'oil' && m >= D.HIST_MONTHS) extra = c === 'US' ? 3 * Math.log(G.wti / this.A.wtiSec) : 1.2 * Math.log(G.wcs / this.A.wcsSec);
          const ann = d.beta * dev + d.trend[c] + shock + d.rate * rGap + extra + 1.2 * this.rngSec.n();
          const w = s.base * s.R;
          wsum += w; msum += w * ann / 1200;
          return ann / 1200;
        });
        const mean = msum / wsum;
        this.userAgg[c] = uw ? usum / uw : 0; // feeds aggregate demand next month
        this.userSup[c] = uw ? ssum / uw : 0; // feeds potential (and actual) growth next month
        T.sectors.forEach((s, i) => {
          if (!s.user) { s.R *= 1 + gm + raws[i] - mean; return; }
          const age = m - s.born;
          if (age < s.ramp) s.R = 0.03 + 0.97 * (age + 1) / s.ramp;
          else s.R *= (1 + s.growth / 100) ** (1 / 12) * (1 + (gm - (c === 'US' ? 0.0017 : 0.0014)) * 0.8);
        });
      }
      T.hpiHist.push(T.hpi);
      // sector prices
      const cpiR = T.cpi;
      const oilRef = c === 'US' ? G.wti / 68 : G.wcs / 54;
      let N = 0, real = 0, profits = 0, oilNom = 0;
      for (const s of T.sectors) {
        let P;
        switch (s.def.price) {
          case 'oil': P = 0.85 * oilRef + 0.15 * cpiR; break;
          case 'metals': P = 0.5 * G.metals / 125 + 0.5 * cpiR; break;
          case 'ag': P = 0.55 * G.ag / 112 + 0.45 * cpiR; break;
          case 'util': P = cpiR * (0.85 + 0.15 * G.wti / 68); break;
          case 'tech': P = cpiR * 0.99 ** (m / 12); break;
          default: P = cpiR;
        }
        s.P = P;
        s.prevNominal = s.nominal;
        s.nominal = s.base * s.R * P;
        while (s.realHist.length < m) s.realHist.push(0);
        s.realHist.push(s.R);
        N += s.nominal; real += s.base * s.R;
        let margin = s.def.margin;
        if (s.key === 'oil') { margin = clamp(0.25 + 0.45 * (P / cpiR - 1), 0.03, 0.6); oilNom = s.nominal; }
        if (s.key === 'mining') margin = clamp(0.15 + 0.3 * (P / cpiR - 1), 0.03, 0.45);
        if (s.key === 'fin') margin = 0.22 + 0.012 * (mc.policy - 2);
        s.profit = s.nominal * margin;
        profits += s.profit;
      }
      T.N = N; T.real = real;
      // employment
      const lf = T.pop * p.lfRate * (1 - 0.002 * (t - 2021)) * (1 - ((this.jobsLeft && this.jobsLeft[c]) || 0) / 100 / p.lfRate);
      const emp = lf * (1 - mc.u / 100);
      let ew = 0;
      for (const s of T.sectors) { s.ew = s.empShare * Math.max(0, s.R) ** (s.key === 'tech' ? 0.4 : 0.6) * Math.max(0.05, 1 + this.uJobs(m, c, s.key) / 100); ew += s.ew; }
      for (const s of T.sectors) s.emp = emp * s.ew / ew;
      const laborShare = p.laborShare - (c === 'CA' ? 0.25 * (oilNom / N - 0.055) : 0);
      const autoProfit = this.autoShift[c] * N;           // profits that used to be paychecks
      const wageBill = (laborShare - this.autoShift[c]) * N;
      profits += autoProfit;
      const techS = T.sectors.find((x) => x.key === 'tech'); if (techS) techS.profit += autoProfit;
      const avgWage = wageBill / emp;

      // equity & bond markets
      T.eqPrev = T.eqIdx || mc.eq; T.eqIdx = mc.eq;
      const eqRetLocal = mc.eq / T.eqPrev - 1;
      const y10Prev = T.y10Prev === null ? mc.y10 : T.y10Prev;
      const bondPriceRet = -7 * (mc.y10 - y10Prev) / 100;
      if (!first) {
        T.eqTR *= 1 + eqRetLocal + p.divYield / 1200;
        T.bondTR *= 1 + bondPriceRet + y10Prev / 1200;
      }
      T.y10Prev = mc.y10;
      const hist = T.hist;
      const eqYearAgo = hist.eq.length >= 12 ? hist.eq[hist.eq.length - 12] : D.T0 === 2021 ? (c === 'US' ? SPX_2020 : TSX_2020)[m] : lin(c === 'US' ? D.spx : D.tsx, t - 1);
      const eqYoY = mc.eq / eqYearAgo - 1;

      // household portfolio return (Canadians hold ~50% US equities)
      let hhEqRet = eqRetLocal;
      if (c === 'CA') {
        const us = this.macro.US.eq * G.fx, usPrev = (this.T.CA.usEqCadPrev || us);
        hhEqRet = 0.5 * eqRetLocal + 0.5 * (us / usPrev - 1);
        this.T.CA.usEqCadPrev = us;
      }

      // ---- government revenue (annualized) ----
      const tx = p.tax, hh = T.hh;
      const hpiLag = T.hpiHist[Math.max(0, T.hpiHist.length - 13)];
      const rev = {
        pit: tx.pit * wageBill * (1 + 0.25 * clamp(eqYoY, -0.3, 0.4)),
        payroll: tx.payroll * wageBill,
        corp: tx.corp * (profits - autoProfit) + p.autoTaxEff * autoProfit, // automation profits taxed at a low effective rate
        prop: tx.prop * T.N0 * (0.5 * hpiLag + 0.5 * cpiR) * (T.pop / p.pop0),
        royalty: tx.royalty * oilNom * clamp(0.6 + 0.4 * oilRef / cpiR, 0.4, 1.8),
        other: tx.other * N + this.uAdd(m, c, 'taxes') / 100 * N,
      };
      const X = Math.max(0, mc.xShare / 100 * N - this.tx[c].lostX), M = mc.mShare / 100 * N;
      rev.customs = mc.tariff / 100 * M + this.tx[c].customs;
      const spendNI = mc.spend / 100 * N;
      const sp = p.spendSplit;
      const transfers = spendNI * sp.transfers, pubWages = spendNI * sp.wages, procurement = spendNI * sp.procurement;
      const interest = T.debt * T.effRate / 100;
      const autoPayout = p.autoPayout * autoProfit * (1 - p.autoTaxEff); // the rest is retained / used for buybacks
      const dividends = hh.equities * p.divYield / 100 + 0.5 * autoPayout; // ~half of payouts reach town households' spending money
      const interestInc = hh.deposits * Math.max(0, mc.policy - 1) / 200 + hh.bonds * mc.y10 / 100;
      const mixed = (c === 'US' ? 0.16 : 0.02) * N;
      const dpi = wageBill + transfers + mixed + dividends + interestInc - rev.pit - rev.payroll - 0.7 * rev.prop;
      const savings = mc.saving / 100 * dpi;
      const C = dpi - savings;
      rev.sales = tx.sales * C;
      const revenue = Object.values(rev).reduce((a, b) => a + b, 0);
      const balance = revenue - spendNI - interest;

      // ---- investment, credit ----
      const rGap = mc.policy - mc.infl - this.rNow[c];
      const Ibus = p.invBus / 100 * N * (1 - 0.02 * rGap);
      const Ires = p.invRes / 100 * N * clamp(1 + mc.hpiYoY / 100, 0.75, 1.3);
      const mortG = clamp(0.45 * mc.hpiYoY + 2.5 - 0.5 * (mc.mort - 4.5), 0.5, 11) / 100;

      if (!first) {
        T.debt -= balance / 12;
        T.effRate += (0.3 * mc.policy + 0.7 * mc.y10 - T.effRate) / 60;
        T.mortEff += (mc.mort - T.mortEff) / 60;
        hh.equities = hh.equities * (1 + hhEqRet) + savings / 12 * 0.45;
        hh.bonds = hh.bonds * (1 + bondPriceRet) + savings / 12 * 0.15;
        hh.deposits += savings / 12 * 0.40;
        hh.realEstate = hh.realEstate * (T.hpi / T.hpiPrev) + Ires / 12 * 0.8;
        hh.mortgages *= (1 + mortG) ** (1 / 12);
        hh.consumer *= prevN ? N / prevN : 1;
      }
      const netWorth = hh.realEstate + hh.equities + hh.bonds + hh.deposits - hh.mortgages - hh.consumer;
      const mortLending = hh.mortgages * (mortG + 0.06) / 12;
      const mortPay = hh.mortgages * (T.mortEff / 100 + 0.06) / 12;
      const fx = c === 'US' ? 1 : 1 / G.fx;

      // ---- money flows (monthly, local currency) ----
      const deficit = Math.max(0, -balance);
      T.flows = {
        wages: (wageBill - pubWages + mixed + dividends) / 12,
        consumption: C / 12,
        hhTax: (rev.pit + rev.payroll + 0.7 * rev.prop) / 12,
        bizTax: (rev.corp + rev.sales + 0.3 * rev.prop + rev.royalty + rev.customs + rev.other) / 12,
        transfers: (transfers + pubWages) / 12,
        procurement: procurement / 12,
        savings: savings / 12 + mortPay,
        mortgages: mortLending,
        bizCredit: Ibus / 12,
        govInterest: interest / 12,
        bondSales: deficit / 12,
        imports: M / 12,
        exports: X / 12,
        toPartner: X * mc.bil / 12,
      };
      T.rev = rev; T.revenue = revenue; T.balance = balance; T.spend = spendNI + interest; T.interest = interest;
      T.C = C; T.dpi = dpi; T.savings = savings; T.Ibus = Ibus; T.Ires = Ires; T.X = X; T.M = M;
      T.autoProfit = autoProfit; T.autoRetained = autoProfit * (1 - p.autoTaxEff) * (1 - p.autoPayout);
      T.profits = profits; T.wageBill = wageBill; T.emp = emp; T.avgWage = avgWage; T.netWorth = netWorth;
      T.fxToUsd = fx; T.eqYoY = eqYoY;
      Object.assign(T, { mortPay, mortLending, dividends, interestInc, transfers, procurement, mixed, deficit });

      // ---- records ----
      const realYearAgo = m >= 12 ? hist.real[m - 12] : T.realPre[m] * (hist.real[0] || real);
      hist.real.push(real);
      hist.realYoY.push((real / realYearAgo - 1) * 100);
      hist.N.push(N); hist.Nusd.push(N * fx);
      hist.infl.push(mc.infl); hist.u.push(mc.u); hist.policy.push(mc.policy); hist.y10.push(mc.y10); hist.mort.push(mc.mort);
      hist.eq.push(mc.eq); hist.eqTR.push(T.eqTR); hist.bondTR.push(T.bondTR);
      hist.rev.push(revenue); hist.revUsd.push(revenue * fx); hist.bal.push(balance / N * 100); hist.debt.push(T.debt / N * 100);
      const home = p.homePrice0 * T.hpi;
      hist.home.push(home); hist.homeUsd.push(home * fx);
      hist.pop.push(T.pop); hist.gdpPc.push(N / T.pop); hist.gdpPcUsd.push(N / T.pop * fx);
      hist.nwPc.push(netWorth / T.pop); hist.wage.push(avgWage); hist.emp.push(emp);
      hist.wageBill.push(wageBill); hist.profits.push(profits); hist.laborTax.push(rev.pit + rev.payroll); hist.corpTax.push(rev.corp); hist.C.push(C);
    }

    companiesStep(m) {
      if (m === 0) { for (const co of this.companies) co.hist.push(co.price); return; }
      for (const co of this.companies) {
        const T = this.T[co.town];
        const s = T.sectors.find((x) => x.key === co.s);
        const mkt = T.eqIdx / T.eqPrev - 1;
        const secG = s.nominal / s.prevNominal - 1;
        const aggG = T.hist.N[m] / T.hist.N[m - 1] - 1;
        const lev = co.s === 'oil' ? 1.1 : 1.6;
        const ret = co.beta * mkt + lev * (secG - aggG) + 0.055 * this.rngCo.n();
        co.price = Math.max(0.5, co.price * (1 + ret));
        co.hist.push(co.price);
        if (m % 12 === 0) co.yearOpen = co.hist[m - 1];
      }
    }

    annualStep(m) {
      const y = D.T0 + Math.floor(m / 12);
      const row = { year: y };
      for (const c of ['US', 'CA']) {
        const T = this.T[c], h = T.hist;
        const sl = (a) => a.slice(m - 11, m + 1);
        const avg = (a) => a.reduce((x, v) => x + v, 0) / a.length;
        const nom = avg(sl(h.N));
        const realAvg = avg(sl(h.real));
        let prevReal, prevNom;
        if (m >= 23) { prevReal = avg(h.real.slice(m - 23, m - 11)); prevNom = avg(h.N.slice(m - 23, m - 11)); }
        else {
          prevReal = avg(T.realPre) * h.real[0];
          prevNom = avg(T.nomPre) * h.N[0];
        }
        row[c] = {
          gdp: nom, gdpUsd: avg(sl(h.Nusd)), realG: (realAvg / prevReal - 1) * 100, nomG: (nom / prevNom - 1) * 100,
          infl: avg(sl(h.infl)), u: h.u[m], policy: h.policy[m], y10: h.y10[m],
          rev: avg(sl(h.rev)), revUsd: avg(sl(h.revUsd)), bal: avg(sl(h.bal)), debt: h.debt[m],
          eq: h.eq[m], home: h.home[m], pop: h.pop[m], gdpPc: nom / avg(sl(h.pop)), gdpPcUsd: avg(sl(h.gdpPcUsd)),
          nwPc: h.nwPc[m], wage: h.wage[m],
        };
      }
      row.wti = this.G.hist.wti.slice(m - 11, m + 1).reduce((a, b) => a + b, 0) / 12;
      row.fx = this.G.fx;
      this.annual.push(row);
    }



    // ---------------- scenario plumbing ----------------
    uAdd(m, c, variable) {
      let v = 0;
      for (const ev of this.iv) {
        if (ev.kind === 'macro_shock' && ev.variable === variable && ev.mode !== 'set' && townOk(ev, c)) v += ev.value * envelope(ev, m);
      }
      return v;
    }
    uLevel(m, c, variable, core) {
      let v = core;
      for (const ev of this.iv) {
        if (ev.kind !== 'price_shock' || ev.variable !== variable) continue;
        if (variable === 'equities' && !townOk(ev, c)) continue;
        const e = envelope(ev, m);
        if (!e) continue;
        if (ev.mode === 'set') v = v + (ev.value - v) * e;
        else if (ev.mode === 'multiply') v = v * (1 + (ev.value - 1) * e);
        else v = v + ev.value * e;
      }
      return v;
    }
    // policy-rate change imposed by the user's scenario events in this month, in points (added shocks, plus 'set'
    // shocks measured from the rate when the shock began)
    userPolicy(m, c) {
      let v = this.uAdd(m, c, 'policy_rate');
      this.iv.forEach((ev, i) => {
        if (ev.kind !== 'macro_shock' || ev.variable !== 'policy_rate' || ev.mode !== 'set' || !townOk(ev, c)) return;
        const e = envelope(ev, m);
        if (!e) return;
        if (!this.setBase) this.setBase = {};
        const k = i + c;
        if (this.setBase[k] === undefined) this.setBase[k] = this.macro[c] ? this.macro[c].policy : ev.value;
        v += (ev.value - this.setBase[k]) * e;
      });
      return v;
    }
    uRate(m, c, variable, v) {
      for (const ev of this.iv) {
        if (ev.kind === 'macro_shock' && ev.variable === variable && ev.mode === 'set' && townOk(ev, c)) {
          const e = envelope(ev, m);
          if (e) v = v * (1 - e) + ev.value * e;
        }
      }
      return v;
    }
    uSectorSplit(m, c, key) {
      const r = { supply: 0, demand: 0 };
      for (const ev of this.iv) {
        if (ev.kind !== 'sector_shock' || ev.sector !== key || !townOk(ev, c)) continue;
        const v = ev.value * envelope(ev, m);
        if (isFinite(ev.to)) r.demand += v; else r.supply += v; // permanent = structural/productivity
      }
      return r;
    }
    uJobs(m, c, key) {
      let v = 0;
      for (const ev of this.iv) if (ev.kind === 'sector_shock' && ev.sector === key && townOk(ev, c) && ev.jobs_pct) v += Number(ev.jobs_pct) * envelope(ev, m);
      return Math.max(-95, v);
    }
    // workers displaced by job-intensity cuts: ~60% become unemployed, reabsorbed with a ~3-year half-life
    // share of laid-off workers in a sector who eventually find new work (from the scenario; default 50%)
    uReemploy(m, c, key) {
      for (const ev of this.iv) if (ev.kind === 'sector_shock' && ev.sector === key && townOk(ev, c) && ev.jobs_pct && ev.from <= m)
        return clamp(ev.reemploy_pct == null ? 50 : Number(ev.reemploy_pct), 0, 100) / 100;
      return 0.5;
    }
    // Workers displaced by automation. ~85% register as unemployed at first. Those who will be re-employed
    // find work with a ~3-year half-life at ~60% of their old pay. The rest stay jobless: ~70% keep looking
    // (long-term unemployed), and ~30% give up and leave the labour force.
    jobsStep(m, c) {
      const T = this.T[c], prev = this.jobsPrev[c];
      const totE = T.emp || 0;
      let reab = 0, perm = 0, wageLoss = 0;
      if (totE) for (const s of T.sectors) {
        const j = this.uJobs(m, c, s.key), jp = prev[s.key] || 0;
        prev[s.key] = j;
        if (j === jp) continue;
        const d = (s.emp / totE) * (1 - (1 + j / 100) / (1 + jp / 100));
        const r = this.uReemploy(m, c, s.key);
        const premium = s.key === 'tech' ? 1.4 : s.key === 'fin' ? 1.3 : s.key === 'prof' ? 1.2 : 1.0;
        reab += d * r; perm += d * (1 - r);
        wageLoss += d * premium * (1 - 0.6 * r); // pay that is never earned again by these workers
      }
      const st = this.jobsState || (this.jobsState = { US: { reab: 0, perm: 0, out: 0 }, CA: { reab: 0, perm: 0, out: 0 } });
      const J = st[c];
      J.reab = J.reab * (1 - 1 / 52) + 85 * reab;
      J.perm += 70 * perm;                               // long-term unemployed (in the unemployment rate)
      J.out += 100 * perm * 0.3;                         // discouraged workers who leave the labour force
      this.jobsLeft = this.jobsLeft || { US: 0, CA: 0 };
      this.jobsLeft[c] = J.out;
      this.jobsUPrev = this.jobsUPrev || { US: 0, CA: 0 };
      this.jobsUPrev[c] = this.jobsU[c];
      this.jobsU[c] = J.reab + J.perm;
      // income shift: automated jobs' wages become (mostly retained, lightly taxed) company profits
      this.autoCum[c] += wageLoss;
      this.autoShiftPrev[c] = this.autoShift[c];
      this.autoShift[c] = Math.max(0, D.towns[c].laborShare * this.autoCum[c]);
      return this.jobsU[c];
    }
    uSector(m, c, key) {
      let v = 0;
      for (const ev of this.iv) if (ev.kind === 'sector_shock' && ev.sector === key && townOk(ev, c)) v += ev.value * envelope(ev, m);
      return v;
    }
    userG(m, c) {
      const d = (k) => this.uAdd(m, c, k) - this.uAdd(m - 1, c, k);
      return this.uAdd(m, c, 'gdp_growth') + 12 * (0.8 * d('gov_spending') - 0.5 * d('taxes')) + this.userAgg[c];
    }
    announceUserEvents(m) {
      for (const ev of this.iv) {
        if (ev.from !== m) continue;
        const what = ev.kind === 'new_node' && ev.node ? `New building: ${ev.node.icon || '🏗️'} ${ev.node.name}` : (ev.label || ev.kind);
        this.events.push({ m, town: ev.town === 'both' || !ev.town ? 'both' : ev.town, text: `Scenario: ${what}`, proj: m >= D.HIST_MONTHS, user: true, label: label(m) });
      }
    }
    addPendingNodes(c, m) {
      const T = this.T[c];
      for (const ev of this.iv) {
        if (ev.kind !== 'new_node' || !ev.node || ev.from > m || !townOk(ev, c)) continue;
        const n = ev.node;
        const key = 'x_' + String(n.key || n.name || 'node').toLowerCase().replace(/[^a-z]/g, '').slice(0, 12) + ev.id;
        if (T.sectors.some((x) => x.key === key)) continue;
        const share = clamp(Number(n.gdp_share_pct) || 1, 0.05, 25) / 100;
        const def = { key, name: n.name || 'New industry', short: (n.short || n.name || 'New').slice(0, 18), bicon: n.icon || '🏗️', icon: n.icon || '🏗️',
          zone: ['ind', 'com', 'civ'].includes(n.zone) ? n.zone : 'com', beta: 0.8, trend: { US: 0, CA: 0 }, rate: -0.2, price: 'cpi', margin: 0.15, user: true };
        T.sectors.push({
          def, key, name: def.name, icon: def.icon, user: true, born: m, ramp: ev.ramp, growth: Number(n.growth_pct) || 3,
          base: share * T.N / T.cpi, empShare: clamp(Number(n.jobs_share_pct) || share * 60, 0.05, 20) / 100,
          R: 0.03, P: T.cpi, nominal: 0, prevNominal: 0, yearAgoNominal: [], realHist: [], emp: 0,
          io: { suppliers: n.suppliers || [], customers: n.customers || [] },
        });
      }
    }
    computeTariffs(m) {
      this.txPrev = this.tx;
      const tx = emptyTx();
      const io = D.io;
      if (this.T.US.X === undefined) { this.tx = tx; return; }
      for (const ev of this.iv) {
        if (ev.kind !== 'tariff') continue;
        const e = envelope(ev, m);
        const I = ev.imposer === 'US' || ev.imposer === 'CA' ? ev.imposer : (ev.town === 'CA' ? 'CA' : 'US');
        const E = I === 'US' ? 'CA' : 'US';
        const rate = Number(ev.tariff_rate) || 0;
        const cov = Math.min(100, Math.max(0, ev.tariff_coverage_pct == null || ev.tariff_coverage_pct === 0 ? 100 : Number(ev.tariff_coverage_pct))) / 100;
        const drop = Math.min(0.7, 0.012 * rate) * cov;
        const ET = this.T[E], IT = this.T[I];
        const rows = io.toPartner[E], tot = rows.reduce((a, r) => a + r[2], 0);
        const conv = ET.fxToUsd / IT.fxToUsd;
        const phaseIn = m >= ev.from && m < ev.from + 12, phaseOut = isFinite(ev.to) && m >= ev.to && m < ev.to + 12;
        const sign = phaseIn ? -1 : phaseOut ? 1 : 0;
        const grossX = ET.X + (this.txPrev ? this.txPrev[E].lostX : 0);
        for (const s of [...new Set(ev.tariff_sectors || [])]) {
          const sRows = rows.filter((r) => r[0] === s);
          if (!sRows.length) continue;
          const sSum = sRows.reduce((a, r) => a + r[2], 0);
          const xs = grossX * this.macro[E].bil * sSum / tot;
          if (e > 0) {
            const lost = xs * drop * e;
            tx[E].lostX += lost;
            tx.cut[E][s] = 1 - (1 - (tx.cut[E][s] || 0)) * (1 - drop * e);
            tx[I].customs += rate / 100 * (xs * cov - lost) * conv;
            tx[I].infl += rate * (xs * cov * conv / Math.max(1, IT.C)) * 0.6 * e;
          }
          if (!sign) continue;
          const secE = ET.sectors.find((x) => x.key === s);
          if (secE) tx[E].sector[s] = (tx[E].sector[s] || 0) + sign * xs * drop / secE.nominal * 100;
          for (const r of sRows) {
            const secB = IT.sectors.find((x) => x.key === r[1]);
            if (secB) tx[I].sector[r[1]] = (tx[I].sector[r[1]] || 0) + sign * 0.5 * rate / 100 * xs * cov * conv * (r[2] / sSum) / secB.nominal * 100;
          }
          const secI = IT.sectors.find((x) => x.key === s);
          if (secI) tx[I].sector[s] = (tx[I].sector[s] || 0) - sign * 0.4 * xs * drop * conv / secI.nominal * 100;
        }
      }
      for (const c of ['US', 'CA']) {
        const rows = io.toPartner[c], tot = rows.reduce((a, r) => a + r[2], 0);
        tx.cutAvg[c] = Math.min(0.95, rows.reduce((a, r) => a + r[2] / tot * (tx.cut[c][r[0]] || 0), 0));
      }
      this.tx = tx;
    }

    // ---------------- sector-level money flow graph ----------------
    // Edges carry money (monthly, local currency); goods & services move the opposite way.
    buildFlows() {
      const m = this.m;
      const io = D.io, G = this.G;
      const out = { US: [], CA: [], cross: [] };
      const norm = (o) => { const t = Object.values(o).reduce((a, b) => a + b, 0); const r = {}; for (const k in o) r[k] = o[k] / t; return r; };
      for (const c of ['US', 'CA']) {
        const T = this.T[c], rev = T.rev;
        const map = new Map();
        const add = (from, to, val, kind) => {
          if (!(val > 0) || from === to) return;
          const k = from + '>' + to;
          const e = map.get(k);
          if (e) { e.val += val / 12; if (!e.kinds.includes(kind)) e.kinds.push(kind); }
          else map.set(k, { from, to, val: val / 12, kinds: [kind] });
        };
        const sec = {}; for (const s of T.sectors) sec[s.key] = s;
        // wages
        let lw = 0; for (const s of T.sectors) lw += (io.labor[s.key] ?? 0.5) * s.nominal;
        for (const s of T.sectors) add(s.key, 'H', T.wageBill * (io.labor[s.key] ?? 0.5) * s.nominal / lw, 'Wages');
        // household spending
        const cw = norm(io.consumption[c]);
        for (const k in cw) add('H', k, T.C * cw[k], 'Consumer spending');
        // supply chains
        for (const b in io.suppliers) {
          const amt = io.interm[b] * sec[b].nominal, w = norm(io.suppliers[b]);
          for (const j in w) add(b, j, amt * w[j], 'Supplies & inputs');
        }
        // scenario-added buildings
        for (const s of T.sectors) {
          if (!s.user || !s.io) continue;
          const sw = s.io.suppliers.length ? norm(Object.fromEntries(s.io.suppliers.map((x) => [x.sector, x.weight]))) : {};
          for (const j in sw) if (sec[j] || j === 'H' || j === 'gov' || j === 'port') add(s.key, j, 0.6 * s.nominal * sw[j], 'Supplies & inputs');
          const cw2 = s.io.customers.length ? norm(Object.fromEntries(s.io.customers.map((x) => [x.sector, x.weight]))) : {};
          for (const j in cw2) if (sec[j] || j === 'H' || j === 'gov' || j === 'port') add(j, s.key, 1.6 * s.nominal * cw2[j], j === 'port' ? 'Export sales' : 'Sales');
          if (m - s.born < s.ramp) add('fin', 'constr', s.base * 0.8, `Financing ${s.def.short}`);
        }
        // government
        const pw = norm(io.procurement[c]);
        for (const k in pw) add('gov', k, T.procurement * pw[k], c === 'CA' && k === 'health' ? 'Public healthcare funding' : 'Gov contracts & funding');
        add('gov', 'H', T.transfers, 'Pensions & benefits');
        add('H', 'gov', rev.pit + rev.payroll + 0.7 * rev.prop, 'Income, payroll & property tax');
        for (const s of T.sectors) {
          if (s.key === 'gov') continue;
          add(s.key, 'gov', rev.corp * s.profit / T.profits + rev.other * s.nominal / T.N + 0.3 * rev.prop * s.nominal / T.N, 'Corporate tax & fees');
        }
        const salesW = { retail: .6, hosp: .15, auto: .1, oil: .05, util: .1 };
        for (const k in salesW) add(k, 'gov', rev.sales * salesW[k], c === 'CA' ? 'GST/HST collected' : 'Sales tax collected');
        add('oil', 'gov', rev.royalty, c === 'CA' ? 'Oil royalties' : 'Severance tax');
        add('retail', 'gov', rev.customs * 0.6, 'Tariffs'); add('manu', 'gov', rev.customs * 0.4, 'Tariffs');
        add('gov', 'fin', T.interest, 'Interest on public debt');
        add('fin', 'gov', T.deficit, 'Bond purchases (deficit)');
        // finance
        add('H', 'fin', T.savings + T.mortPay * 12, 'Savings & mortgage payments');
        add('fin', 'constr', T.Ires, 'Mortgages → home building');
        add('fin', 'constr', T.Ibus * 0.35, 'Business investment');
        add('fin', 'manu', T.Ibus * 0.35, 'Business investment');
        add('fin', 'tech', T.Ibus * 0.30, 'Business investment');
        add('fin', 'H', T.dividends + T.interestInc, 'Dividends & interest');
        // rest-of-world trade through the port
        const other = c === 'US' ? 'CA' : 'US';
        const toPartner = T.X * this.macro[c].bil;
        const fromPartner = this.T[other].X * this.macro[other].bil * (c === 'US' ? 1 / G.fx : G.fx);
        const xw = norm(io.exportsWorld[c]), mw = norm(io.importsWorld);
        for (const k in xw) add('port', k, Math.max(0, T.X - toPartner) * xw[k], 'Exports to the world');
        for (const k in mw) add(k, 'port', Math.max(0, T.M - fromPartner) * mw[k], 'Imports from the world');
        out[c] = [...map.values()];
        // cross-border: money flows from the buyer (other town) to the seller (this town), in USD
        const tp = io.toPartner[c], tot = tp.reduce((a, r) => a + r[2], 0);
        for (const [seller, buyer, sh, what] of tp) {
          if (!this.T[other].sectors.some((x) => x.key === buyer) && buyer !== 'H') continue;
          out.cross.push({ fromTown: other, from: buyer, toTown: c, to: seller, val: toPartner * sh / tot / 12 * T.fxToUsd * (1 - (this.tx.cut[c][seller] || 0)) / (1 - this.tx.cutAvg[c]), kinds: [what + ((this.tx.cut[c][seller] || 0) > 0.01 ? ' (tariffed)' : '')], exporter: c });
        }
      }
      this.graph = out;
    }

    stepMonth() {
      if (this.done) return null;
      const m = ++this.m;
      const t = D.T0 + m / 12;
      if (m >= D.HIST_MONTHS && !D.KNOWN) this.rollProjectedEvents(m);
      if (m >= D.HIST_MONTHS && D.KNOWN) this.knownEvents(m, t);
      this.announceUserEvents(m);
      this.computeTariffs(m);
      this.globalStep(m, t);
      this.gapPrev = { ...this.gap };
      this.macroStep(m, t);
      this.lnOilMultPrev = this.G.lnOilMult;
      for (const k of ['wti', 'wcs', 'fx', 'metals', 'ag', 'usd']) this.G.hist[k].push(this.G[k]);
      this.townStep('US', m, t);
      this.townStep('CA', m, t);
      this.buildFlows();
      this.companiesStep(m);
      const absM = D.T0 * 12 + m;
      if (m < D.HIST_MONTHS) for (const e of D.events) if (e[0] === absM) this.news(m, e[1], e[2], false);
      if (m === D.HIST_MONTHS - 1) this.news(m, 'both', 'End of historical calibration. Everything after this point is a model projection.', false);
      if (m % 12 === 11) this.annualStep(m);
      if (m >= D.MONTHS) this.done = true;
      return m;
    }
  }

  function fmtPct(v) { return (v >= 0 ? '+' : '') + v.toFixed(1) + '%'; }

  setPeriod();
  const api = { Sim, label, D, setPeriod, getPeriod, PERIOD_LIMITS };
  global.EcoEngine = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
