/* EcoSim v1 — calibration data.
 * Keyframes are [year, month, value]. Values between keyframes are interpolated.
 * Jan 2021 – Dec 2025 is calibrated to approximate published macro data
 * (BEA/StatCan GDP, BLS/StatCan CPI & unemployment, Fed/BoC policy rates,
 * Treasury/GoC yields, WTI/WCS, S&P 500/TSX, Case-Shiller/CREA HPI).
 * Jan 1996 – Dec 2020 (used when a run starts before 2021) comes from FRED (js/actuals.js) where FRED has the
 * series, and from rounded published figures otherwise (marked "approx." below).
 * After the takeover date (default Jan 2026) the engine projects endogenously.
 */
(function (global) {
  const K = (arr) => arr.map(([y, m, v]) => [y + (m - 1) / 12, v]);

  const DATA = {
    // the simulated period is set by EcoEngine.setPeriod(); defaults: Jan 2021 → history until Dec 2025 → Jan 2031
    T0: 2021,
    MONTHS: 120,
    HIST_MONTHS: 60,

    // Real GDP growth, quarter-over-quarter, seasonally adjusted annual rate (%)
    gdpQ: {
      US: { 2020: [-5.5, -28.0, 34.8, 4.2], 2021: [5.6, 6.4, 3.5, 7.4], 2022: [-1.0, 0.3, 2.7, 3.4],
            2023: [2.8, 2.4, 4.4, 3.2], 2024: [1.6, 3.0, 3.1, 2.4], 2025: [-0.6, 3.8, 3.0, 1.0] },
      CA: { 2020: [-7.8, -38.0, 41.0, 9.0], 2021: [6.3, -2.8, 6.0, 7.0], 2022: [3.1, 4.0, 2.3, -0.3],
            2023: [2.5, 1.4, -0.5, 0.1], 2024: [1.9, 2.2, 1.0, 2.6], 2025: [2.0, -1.6, 2.6, 0.5] },
    },

    // CPI inflation, year over year (%)
    cpi: {
      US: K([[2020,12,1.4],[2021,1,1.4],[2021,3,2.6],[2021,4,4.2],[2021,5,5.0],[2021,6,5.4],[2021,9,5.4],[2021,10,6.2],
             [2021,12,7.0],[2022,3,8.5],[2022,6,9.1],[2022,9,8.2],[2022,12,6.5],[2023,3,5.0],[2023,6,3.0],[2023,9,3.7],
             [2023,12,3.4],[2024,3,3.5],[2024,6,3.0],[2024,9,2.4],[2024,12,2.9],[2025,3,2.4],[2025,4,2.3],[2025,6,2.7],
             [2025,9,3.0],[2025,12,2.8]]),
      CA: K([[2020,12,0.7],[2021,1,1.0],[2021,3,2.2],[2021,4,3.4],[2021,6,3.1],[2021,9,4.4],[2021,10,4.7],[2021,12,4.8],
             [2022,3,6.7],[2022,6,8.1],[2022,9,6.9],[2022,12,6.3],[2023,3,4.3],[2023,6,2.8],[2023,8,4.0],[2023,12,3.4],
             [2024,3,2.9],[2024,6,2.7],[2024,9,1.6],[2024,12,1.8],[2025,2,2.6],[2025,4,1.7],[2025,6,1.9],[2025,9,2.4],
             [2025,12,2.2]]),
    },

    // Unemployment rate (%)
    unemp: {
      US: K([[2021,1,6.4],[2021,4,6.1],[2021,7,5.4],[2021,10,4.5],[2021,12,3.9],[2022,4,3.7],[2022,9,3.5],[2023,1,3.4],
             [2023,6,3.6],[2023,12,3.7],[2024,4,3.9],[2024,7,4.3],[2024,12,4.1],[2025,4,4.2],[2025,8,4.3],[2025,9,4.4],
             [2025,12,4.5]]),
      CA: K([[2021,1,9.4],[2021,4,8.1],[2021,5,8.2],[2021,8,7.1],[2021,12,6.0],[2022,6,4.9],[2022,12,5.0],[2023,6,5.4],
             [2023,12,5.8],[2024,6,6.4],[2024,12,6.7],[2025,3,6.7],[2025,5,7.0],[2025,8,7.1],[2025,10,6.9],[2025,12,6.8]]),
    },

    // Central bank policy rate (%), step function (Fed: effective rate; BoC: overnight target)
    policy: {
      US: K([[2021,1,0.10],[2022,3,0.33],[2022,5,0.83],[2022,6,1.58],[2022,7,2.33],[2022,9,3.08],[2022,11,3.83],
             [2022,12,4.33],[2023,2,4.58],[2023,3,4.83],[2023,5,5.08],[2023,7,5.33],[2024,9,4.83],[2024,11,4.58],
             [2024,12,4.33],[2025,9,4.08],[2025,10,3.88],[2025,12,3.63]]),
      CA: K([[2021,1,0.25],[2022,3,0.5],[2022,4,1.0],[2022,6,1.5],[2022,7,2.5],[2022,9,3.25],[2022,10,3.75],
             [2022,12,4.25],[2023,1,4.5],[2023,6,4.75],[2023,7,5.0],[2024,6,4.75],[2024,7,4.5],[2024,9,4.25],
             [2024,10,3.75],[2024,12,3.25],[2025,1,3.0],[2025,3,2.75],[2025,9,2.5],[2025,10,2.25]]),
    },

    // 10-year government bond yield (%)
    y10: {
      US: K([[2020,12,0.93],[2021,3,1.74],[2021,7,1.24],[2021,12,1.52],[2022,3,2.32],[2022,6,2.98],[2022,7,2.65],
             [2022,10,4.05],[2022,12,3.88],[2023,3,3.48],[2023,6,3.84],[2023,10,4.93],[2023,12,3.88],[2024,4,4.68],
             [2024,9,3.78],[2024,12,4.57],[2025,1,4.54],[2025,3,4.21],[2025,5,4.40],[2025,8,4.23],[2025,10,4.08],
             [2025,12,4.15]]),
      CA: K([[2020,12,0.68],[2021,3,1.56],[2021,7,1.20],[2021,12,1.42],[2022,3,2.40],[2022,6,3.22],[2022,10,3.25],
             [2022,12,3.30],[2023,3,2.90],[2023,6,3.27],[2023,10,4.03],[2023,12,3.11],[2024,4,3.81],[2024,9,2.96],
             [2024,12,3.23],[2025,3,2.97],[2025,6,3.27],[2025,9,3.18],[2025,12,3.20]]),
    },

    // Mortgage spread over 10y (US 30y fixed; CA 5y fixed)
    mortSpread: {
      US: K([[2021,1,1.75],[2022,6,2.4],[2023,6,2.9],[2024,6,2.5],[2025,6,2.25],[2025,12,2.1]]),
      CA: K([[2021,1,1.4],[2022,6,1.7],[2023,6,2.0],[2024,6,1.9],[2025,12,1.7]]),
    },

    // Oil: WTI (USD/bbl) and WCS discount to WTI
    wti: K([[2020,12,47],[2021,1,52],[2021,3,62],[2021,6,71],[2021,10,81],[2021,12,72],[2022,2,92],[2022,3,108],
            [2022,6,115],[2022,8,94],[2022,10,87],[2022,12,77],[2023,3,73],[2023,6,70],[2023,9,89],[2023,12,72],
            [2024,4,85],[2024,7,80],[2024,9,69],[2024,12,70],[2025,1,75],[2025,3,68],[2025,5,61],[2025,6,68],
            [2025,9,64],[2025,11,60],[2025,12,58]]),
    wcsDisc: K([[2021,1,-12],[2021,12,-15],[2022,6,-14],[2022,11,-27],[2023,1,-22],[2023,6,-12],[2023,12,-22],
                [2024,4,-14],[2024,6,-12],[2024,12,-12],[2025,6,-10],[2025,12,-12]]),

    // Equity indices (level at start of month)
    spx: K([[2021,1,3756],[2021,4,3973],[2021,7,4298],[2021,9,4523],[2021,10,4308],[2022,1,4766],[2022,4,4530],
            [2022,7,3785],[2022,9,3955],[2022,10,3586],[2022,11,3872],[2023,1,3840],[2023,4,4109],[2023,7,4450],
            [2023,8,4589],[2023,11,4194],[2024,1,4770],[2024,4,5254],[2024,7,5460],[2024,10,5762],[2025,1,5882],
            [2025,3,5955],[2025,4,5612],[2025,5,5569],[2025,7,6205],[2025,10,6688],[2025,11,6840],[2025,12,6800]]),
    tsx: K([[2021,1,17433],[2021,4,18701],[2021,7,20166],[2021,10,20070],[2022,1,21223],[2022,4,21890],[2022,7,18861],
            [2022,10,18444],[2022,11,19426],[2023,1,19385],[2023,4,20100],[2023,7,20155],[2023,10,19541],
            [2023,11,18873],[2024,1,20958],[2024,4,22167],[2024,7,21876],[2024,10,24000],[2025,1,24728],
            [2025,4,24918],[2025,5,24300],[2025,7,26857],[2025,10,30023],[2025,11,30260],[2025,12,30800]]),

    // USD/CAD exchange rate (CAD per USD)
    fx: K([[2021,1,1.27],[2021,6,1.21],[2021,12,1.27],[2022,6,1.28],[2022,10,1.37],[2022,12,1.355],[2023,6,1.32],
           [2023,10,1.38],[2023,12,1.33],[2024,6,1.37],[2024,9,1.35],[2024,12,1.43],[2025,2,1.45],[2025,4,1.39],
           [2025,6,1.37],[2025,9,1.38],[2025,11,1.40],[2025,12,1.39]]),

    // Commodity price indices (Jan 2021 = 100)
    metals: K([[2021,1,100],[2021,5,135],[2021,12,130],[2022,3,150],[2022,8,120],[2022,12,122],[2023,6,118],
               [2023,12,120],[2024,6,132],[2024,12,135],[2025,4,145],[2025,10,165],[2025,12,163]]),
    ag: K([[2021,1,100],[2021,6,120],[2022,5,145],[2022,12,135],[2023,6,120],[2024,6,112],[2025,6,115],[2025,12,114]]),

    // House price growth, year over year (%)
    hpi: {
      US: K([[2021,1,11],[2021,6,19],[2021,12,18.8],[2022,3,20.6],[2022,8,13],[2022,12,5.5],[2023,5,-0.4],
             [2023,12,5.5],[2024,6,5.4],[2024,12,3.9],[2025,6,1.5],[2025,12,1.3]]),
      CA: K([[2021,1,13],[2021,6,24],[2021,12,26],[2022,3,27],[2022,7,13],[2022,12,-12],[2023,4,-14],[2023,12,-1],
             [2024,6,-3.5],[2024,12,-1],[2025,6,-3.7],[2025,12,-3]]),
    },

    // Personal saving rate (% of disposable income)
    saving: {
      US: K([[2021,1,19],[2021,3,26],[2021,4,13],[2021,12,7.5],[2022,6,3.0],[2022,12,3.4],[2023,6,4.8],[2024,6,4.8],
             [2025,6,4.6],[2025,12,4.5]]),
      CA: K([[2021,1,14],[2021,6,12],[2021,12,8],[2022,6,6],[2022,12,4.6],[2023,6,5.5],[2024,6,6.8],[2024,12,6.5],
             [2025,6,5.2],[2025,12,5]]),
    },

    // Government non-interest spending, all levels (% of GDP)
    govSpend: {
      US: K([[2021,1,44],[2021,6,40],[2021,12,36],[2022,6,33],[2023,6,33.5],[2024,6,34],[2025,6,33.8],[2025,12,33.8]]),
      CA: K([[2021,1,48],[2021,6,44],[2021,12,40.5],[2022,6,38.8],[2023,6,39.8],[2024,6,40.8],[2025,6,41.5],[2025,12,41.5]]),
    },

    // Exports / imports (% of GDP)
    exports: {
      US: K([[2021,1,10.4],[2021,12,11.2],[2022,6,11.9],[2022,12,11.4],[2023,6,11.0],[2024,6,10.9],[2025,6,10.7],[2025,12,10.6]]),
      CA: K([[2021,1,30],[2021,12,32],[2022,6,35.5],[2022,12,33],[2023,6,32.5],[2024,6,33],[2025,3,34],[2025,6,31],[2025,12,31]]),
    },
    imports: {
      US: K([[2021,1,14.0],[2021,12,15.2],[2022,6,16.0],[2022,12,14.8],[2023,6,14.0],[2024,6,14.1],[2025,3,16.5],[2025,6,14.2],[2025,12,13.8]]),
      CA: K([[2021,1,31],[2021,12,32],[2022,6,34],[2022,12,33.5],[2023,6,33.4],[2024,6,33.3],[2025,6,33],[2025,12,32.5]]),
    },
    // Share of exports going to the other country
    bilateral: {
      US: K([[2021,1,0.165],[2025,12,0.155]]),
      CA: K([[2021,1,0.75],[2024,12,0.755],[2025,6,0.71],[2025,12,0.70]]),
    },
    // Effective tariff rate on imports (%)
    tariff: {
      US: K([[2021,1,2.4],[2025,1,2.4],[2025,3,4.0],[2025,5,8.0],[2025,8,10.0],[2025,10,11.0],[2025,12,11.0]]),
      CA: K([[2021,1,1.0],[2025,3,1.5],[2025,4,2.4],[2025,8,2.2],[2025,9,1.3],[2025,12,1.3]]),
    },
    // Population growth (% per year) — includes announced immigration plans through 2027
    popGrowth: {
      US: K([[2021,1,0.2],[2022,1,0.45],[2023,1,0.75],[2024,1,0.95],[2025,1,0.6],[2025,12,0.4],[2027,1,0.35],[2031,1,0.35]]),
      CA: K([[2021,1,0.5],[2022,1,1.8],[2022,9,2.8],[2023,6,3.2],[2024,6,2.2],[2025,1,1.0],[2025,6,0.3],[2025,12,0.0],
             [2026,6,0.1],[2027,6,0.6],[2028,6,0.9],[2031,1,0.9]]),
    },
  };

  // ---------------- Town definitions ----------------
  DATA.towns = {
    US: {
      id: 'US', name: 'Liberty Falls', country: 'United States', flag: '🇺🇸', cur: 'USD', sym: '$',
      pop0: 332000, gdpPerCap0: 68000, lfRate: 0.485, laborShare: 0.53,
      gPot: 1.9, rN: 0.3, nairu: 4.2, piStar: 2.0,
      eqMu: 7.5, eqSig: 15.5, divYield: 1.5,
      debt0: 1.20, effRate0: 1.7,
      // tax rates (applied to bases described in engine)
      autoTaxEff: 0.11, autoPayout: 0.3,
      tax: { pit: 0.198, payroll: 0.119, corp: 0.165, sales: 0.051, prop: 0.030, other: 0.045, royalty: 0.04 },
      spendSplit: { transfers: 0.45, wages: 0.30, procurement: 0.25 },
      invBus: 13.8, invRes: 4.6,
      hh: { realEstate: 108000, equities: 175000, bonds: 30000, deposits: 52000, mortgages: 33000, consumer: 13000 },
      eqHome: 1.0, homePrice0: 345000, indexName: 'S&P 500', bankName: 'Fed',
    },
    CA: {
      id: 'CA', name: 'Maple Ridge', country: 'Canada', flag: '🇨🇦', cur: 'CAD', sym: 'C$',
      pop0: 38200, gdpPerCap0: 63000, lfRate: 0.537, laborShare: 0.51,
      // normal unemployment: half this long-run value, half the average of the 10 years before the takeover
      // (Canada's fell from about 9% in the 1990s to about 6.5% in the 2010s; see docs/BACKTEST.md)
      gPot: 1.5, rN: 0.0, nairu: 6.2, nairuRecent: 0.5, piStar: 2.0,
      eqMu: 6.8, eqSig: 14.0, divYield: 2.8,
      debt0: 1.13, effRate0: 1.8,
      autoTaxEff: 0.14, autoPayout: 0.3,
      tax: { pit: 0.245, payroll: 0.098, corp: 0.27, sales: 0.136, prop: 0.033, other: 0.07, royalty: 0.16 },
      spendSplit: { transfers: 0.40, wages: 0.35, procurement: 0.25 },
      invBus: 11.5, invRes: 7.5,
      hh: { realEstate: 215000, equities: 135000, bonds: 15000, deposits: 45000, mortgages: 48000, consumer: 17000 },
      eqHome: 0.5, homePrice0: 650000, indexName: 'S&P/TSX', bankName: 'BoC',
    },
  };

  // ---------------- Sectors ----------------
  // gdp/emp: shares (%) by town; beta: cyclicality; trend: annual real growth differential (pp);
  // rate: sensitivity to real policy rate gap; price: how sector prices are formed
  DATA.sectors = [
    { key: 'oil', short: 'Oil Field', bicon: '🛢️', zone: 'ind',    name: 'Oil & Gas',                icon: '🛢️', gdp: { US: 1.4, CA: 5.5 },  emp: { US: 0.15, CA: 0.9 }, beta: 0.4, trend: { US: 1.0, CA: 1.0 },  rate: 0,    price: 'oil',    margin: 0.25 },
    { key: 'mining', short: 'Mine & Mill', bicon: '⛏️', zone: 'ind', name: 'Mining, Metals & Forestry', icon: '⛏️', gdp: { US: 0.6, CA: 2.8 },  emp: { US: 0.3, CA: 1.2 },  beta: 1.2, trend: { US: 0, CA: 0.3 },     rate: -0.2, price: 'metals', margin: 0.15 },
    { key: 'agri', short: 'Farms', bicon: '🚜', zone: 'ind',   name: 'Agriculture & Food',       icon: '🌾', gdp: { US: 0.9, CA: 1.8 },  emp: { US: 1.3, CA: 1.5 },  beta: 0.3, trend: { US: 0, CA: 0 },       rate: 0,    price: 'ag',     margin: 0.12 },
    { key: 'util', short: 'Power Plant', bicon: '⚡', zone: 'ind',   name: 'Utilities & Power',        icon: '⚡', gdp: { US: 1.6, CA: 2.2 },  emp: { US: 0.4, CA: 0.8 },  beta: 0.2, trend: { US: 1.0, CA: 0.5 },   rate: 0,    price: 'util',   margin: 0.14 },
    { key: 'constr', short: 'Construction', bicon: '🏗️', zone: 'ind', name: 'Construction',             icon: '🏗️', gdp: { US: 4.3, CA: 7.4 },  emp: { US: 7.5, CA: 7.7 },  beta: 1.7, trend: { US: 0, CA: 0 },       rate: -1.5, price: 'cpi',    margin: 0.08 },
    { key: 'manu', short: 'Factories', bicon: '🏭', zone: 'ind',   name: 'Industrial Manufacturing', icon: '🏭', gdp: { US: 9.0, CA: 8.0 },  emp: { US: 7.5, CA: 8.5 },  beta: 1.4, trend: { US: -0.3, CA: -0.6 }, rate: -0.4, price: 'cpi',    margin: 0.10 },
    { key: 'auto', short: 'Auto Plant', bicon: '🚗', zone: 'ind',   name: 'Auto Manufacturing',       icon: '🚗', gdp: { US: 1.5, CA: 1.2 },  emp: { US: 0.7, CA: 0.7 },  beta: 2.0, trend: { US: -0.5, CA: -0.8 }, rate: -0.8, price: 'cpi',    margin: 0.07 },
    { key: 'tech', short: 'Tech Campus', bicon: '💻', zone: 'com',   name: 'Tech & Software',          icon: '💻', gdp: { US: 7.0, CA: 3.8 },  emp: { US: 3.0, CA: 3.0 },  beta: 0.8, trend: { US: 3.5, CA: 2.5 },   rate: -0.3, price: 'tech',   margin: 0.22 },
    { key: 'fin', short: 'Bank & Exchange', bicon: '🏦', zone: 'com',    name: 'Banking & Insurance',      icon: '🏦', gdp: { US: 7.8, CA: 7.1 },  emp: { US: 4.0, CA: 4.5 },  beta: 0.9, trend: { US: 0.5, CA: 0.5 },   rate: 0.2,  price: 'cpi',    margin: 0.22 },
    { key: 're', short: 'Real Estate', bicon: '🏢', zone: 'com',     name: 'Real Estate & Rentals',    icon: '🏠', gdp: { US: 12.5, CA: 13.0 }, emp: { US: 1.5, CA: 1.5 }, beta: 0.4, trend: { US: 0, CA: 0 },       rate: -0.6, price: 'cpi',    margin: 0.30 },
    { key: 'retail', short: 'Shops & Mall', bicon: '🏬', zone: 'com', name: 'Retail & Wholesale',       icon: '🛒', gdp: { US: 11.5, CA: 10.5 }, emp: { US: 13.5, CA: 15.0 }, beta: 1.0, trend: { US: -0.2, CA: -0.2 }, rate: -0.2, price: 'cpi',  margin: 0.06 },
    { key: 'trans', short: 'Logistics Hub', bicon: '🚚', zone: 'ind',  name: 'Transportation & Logistics', icon: '🚚', gdp: { US: 3.3, CA: 4.5 }, emp: { US: 4.3, CA: 5.2 }, beta: 1.2, trend: { US: 0, CA: 0 },       rate: 0,    price: 'cpi',    margin: 0.07 },
    { key: 'health', short: 'Hospital', bicon: '🏥', zone: 'civ', name: 'Healthcare',               icon: '🏥', gdp: { US: 7.6, CA: 7.3 },  emp: { US: 13.5, CA: 13.5 }, beta: 0.2, trend: { US: 0.9, CA: 0.8 },  rate: 0,    price: 'cpi',    margin: 0.08 },
    { key: 'edu', short: 'Schools', bicon: '🏫', zone: 'civ',    name: 'Education',                icon: '🎓', gdp: { US: 4.5, CA: 5.3 },  emp: { US: 9.0, CA: 7.5 },  beta: 0.1, trend: { US: -0.2, CA: 0 },    rate: 0,    price: 'cpi',    margin: 0.03 },
    { key: 'hosp', short: 'Hotels & Tourism', bicon: '🏨', zone: 'com',   name: 'Hospitality & Tourism',    icon: '🏨', gdp: { US: 3.2, CA: 2.2 },  emp: { US: 8.5, CA: 6.0 },  beta: 1.3, trend: { US: 0, CA: 0 },       rate: -0.2, price: 'cpi',    margin: 0.06 },
    { key: 'prof', short: 'Offices', bicon: '💼', zone: 'com',   name: 'Professional & Business Svcs', icon: '💼', gdp: { US: 10.0, CA: 6.5 }, emp: { US: 12.0, CA: 9.0 }, beta: 1.0, trend: { US: 0.8, CA: 0.6 }, rate: -0.2, price: 'cpi', margin: 0.12 },
    { key: 'gov', short: 'City Hall', bicon: '🏛️', zone: 'civ',    name: 'Government & Defense',     icon: '🏛️', gdp: { US: 8.0, CA: 6.8 },  emp: { US: 9.5, CA: 7.0 },  beta: 0.0, trend: { US: -0.3, CA: 0 },    rate: 0,    price: 'cpi',    margin: 0.0 },
    { key: 'media', short: 'Studios', bicon: '🎬', zone: 'com',  name: 'Entertainment & Media',    icon: '🎬', gdp: { US: 1.5, CA: 1.0 },  emp: { US: 1.5, CA: 1.5 },  beta: 1.1, trend: { US: 0.4, CA: 0.2 },   rate: -0.2, price: 'cpi',    margin: 0.12 },
  ];

  // Sector-specific shocks: annualized real-growth adjustments (pp) over [from, to) (fractional years)
  DATA.sectorShocks = [
    { s: 'hosp',   town: 'US', from: 2021.0, to: 2021.75, adj: 30 },
    { s: 'hosp',   town: 'US', from: 2021.75, to: 2022.75, adj: 10 },
    { s: 'hosp',   town: 'CA', from: 2021.4, to: 2022.4, adj: 30 },
    { s: 'hosp',   town: 'CA', from: 2022.4, to: 2023.2, adj: 8 },
    { s: 'auto',   town: 'US', from: 2021.3, to: 2022.4, adj: -15 },
    { s: 'auto',   town: 'CA', from: 2021.3, to: 2022.4, adj: -18 },
    { s: 'auto',   town: 'US', from: 2022.6, to: 2023.8, adj: 10 },
    { s: 'auto',   town: 'CA', from: 2022.6, to: 2023.8, adj: 10 },
    { s: 'auto',   town: 'CA', from: 2025.25, to: 2025.9, adj: -22 },
    { s: 'auto',   town: 'US', from: 2025.25, to: 2025.9, adj: -4 },
    { s: 'constr', town: 'US', from: 2021.0, to: 2021.9, adj: 6 },
    { s: 'constr', town: 'CA', from: 2021.0, to: 2022.2, adj: 9 },
    { s: 'constr', town: 'US', from: 2022.5, to: 2023.5, adj: -4 },
    { s: 'constr', town: 'CA', from: 2022.5, to: 2023.6, adj: -8 },
    { s: 'constr', town: 'US', from: 2023.0, to: 2025.0, adj: 3 },   // CHIPS/IRA factory construction
    { s: 'tech',   town: 'US', from: 2022.3, to: 2023.1, adj: -5 },
    { s: 'tech',   town: 'CA', from: 2022.3, to: 2023.1, adj: -5 },
    { s: 'tech',   town: 'US', from: 2023.2, to: 2026.0, adj: 6 },   // AI boom
    { s: 'tech',   town: 'CA', from: 2023.4, to: 2026.0, adj: 2.5 },
    { s: 'util',   town: 'US', from: 2024.0, to: 2026.0, adj: 2.5 }, // data centers
    { s: 'mining', town: 'CA', from: 2021.2, to: 2021.8, adj: 6 },   // lumber boom
    { s: 'mining', town: 'CA', from: 2025.2, to: 2025.95, adj: -9 }, // steel/aluminum/lumber tariffs
    { s: 'manu',   town: 'CA', from: 2025.2, to: 2025.95, adj: -5 },
    { s: 'manu',   town: 'US', from: 2021.3, to: 2022.2, adj: 3 },
    { s: 'oil',    town: 'CA', from: 2024.4, to: 2025.4, adj: 6 },   // TMX
    { s: 'oil',    town: 'CA', from: 2025.5, to: 2026.5, adj: 5 },   // LNG Canada
    { s: 'oil',    town: 'US', from: 2021.0, to: 2021.5, adj: -6 },
    { s: 'oil',    town: 'US', from: 2022.0, to: 2024.0, adj: 4 },
    { s: 'fin',    town: 'US', from: 2023.2, to: 2023.5, adj: -8 },  // SVB
    { s: 'gov',    town: 'US', from: 2021.0, to: 2021.6, adj: 2 },
    { s: 'gov',    town: 'US', from: 2025.75, to: 2025.95, adj: -6 }, // shutdown
    { s: 'health', town: 'US', from: 2021.0, to: 2021.8, adj: 3 },
    { s: 'health', town: 'CA', from: 2021.0, to: 2021.8, adj: 3 },
    { s: 'trans',  town: 'US', from: 2021.0, to: 2022.0, adj: 5 },
    { s: 'trans',  town: 'CA', from: 2021.0, to: 2022.0, adj: 4 },
    { s: 're',     town: 'CA', from: 2022.5, to: 2023.6, adj: -3 },
  ];


  // ---------------- Inter-industry money flows (simplified input-output structure) ----------------
  DATA.io = {
    // share of each sector's value added paid as wages (relative weights, normalized to the labour share)
    labor: { oil: .2, mining: .35, agri: .35, util: .3, constr: .6, manu: .5, auto: .5, tech: .55, fin: .45, re: .12,
             retail: .6, trans: .55, health: .75, edu: .85, hosp: .65, prof: .65, gov: .85, media: .5 },
    // intermediate purchases as a multiple of value added
    interm: { oil: .6, mining: .8, agri: 1.3, util: .8, constr: 1.0, manu: 1.6, auto: 2.5, tech: .5, fin: .6, re: .35,
              retail: 2.0, trans: .9, health: .5, edu: .3, hosp: .8, prof: .4, media: .7 },
    // who each sector buys from
    suppliers: {
      oil: { manu: .3, constr: .3, prof: .2, trans: .2 },
      mining: { manu: .3, oil: .3, util: .2, trans: .2 },
      agri: { manu: .4, oil: .3, trans: .3 },
      util: { oil: .6, constr: .2, manu: .2 },
      constr: { manu: .45, mining: .25, prof: .15, trans: .15 },
      manu: { mining: .3, oil: .2, util: .12, trans: .18, prof: .2 },
      auto: { manu: .6, mining: .15, tech: .1, trans: .15 },
      tech: { prof: .35, re: .25, util: .2, fin: .2 },
      fin: { tech: .4, prof: .35, re: .25 },
      re: { constr: .5, util: .2, prof: .3 },
      retail: { manu: .4, agri: .2, trans: .15, re: .12, util: .05, prof: .08 },
      trans: { oil: .5, auto: .25, fin: .25 },
      health: { manu: .35, prof: .2, re: .2, tech: .1, util: .15 },
      edu: { re: .3, tech: .3, util: .2, prof: .2 },
      hosp: { agri: .45, re: .2, util: .15, retail: .2 },
      prof: { tech: .4, re: .35, fin: .25 },
      media: { tech: .4, prof: .3, re: .3 },
    },
    // household spending mix
    consumption: {
      US: { retail: .30, re: .18, health: .12, hosp: .08, fin: .07, util: .03, trans: .03, media: .03, auto: .05, tech: .03, edu: .025, oil: .03, prof: .03 },
      CA: { retail: .31, re: .21, health: .04, hosp: .07, fin: .08, util: .035, trans: .035, media: .03, auto: .06, tech: .03, edu: .01, oil: .035, prof: .03 },
    },
    // government purchases (Canada: public healthcare & education funded by provinces)
    procurement: {
      US: { constr: .25, prof: .2, tech: .12, manu: .15, health: .18, edu: .10 },
      CA: { constr: .18, prof: .12, tech: .06, manu: .06, health: .38, edu: .20 },
    },
    exportsWorld: {
      US: { manu: .30, tech: .15, fin: .08, prof: .12, agri: .08, oil: .12, hosp: .05, auto: .05, media: .05 },
      CA: { oil: .30, mining: .20, manu: .18, agri: .10, auto: .04, prof: .08, tech: .05, trans: .05 },
    },
    importsWorld: { retail: .45, manu: .25, auto: .15, tech: .08, oil: .07 },
    // cross-border trade: [selling sector, buying sector in the other town, share, what is traded]
    toPartner: {
      US: [['manu', 'manu', .20, 'Machinery & parts'], ['manu', 'retail', .15, 'Consumer goods'], ['auto', 'auto', .15, 'Vehicles & parts'],
           ['agri', 'retail', .07, 'Food'], ['oil', 'trans', .08, 'Refined fuels'], ['tech', 'fin', .08, 'Software & cloud'],
           ['prof', 'prof', .10, 'Business services'], ['fin', 'fin', .05, 'Financial services'], ['media', 'H', .04, 'Streaming & media'],
           ['hosp', 'H', .05, 'Canadian tourists'], ['trans', 'trans', .03, 'Freight']],
      CA: [['oil', 'manu', .16, 'Crude oil → refineries'], ['oil', 'util', .11, 'Natural gas & hydro power'], ['auto', 'auto', .12, 'Vehicles & parts'],
           ['mining', 'constr', .07, 'Softwood lumber'], ['mining', 'manu', .06, 'Metals, potash & gold'], ['manu', 'manu', .12, 'Machinery & aluminum'],
           ['manu', 'retail', .06, 'Consumer goods'], ['agri', 'retail', .07, 'Grain, meat & seafood'], ['prof', 'prof', .08, 'Business services'],
           ['tech', 'tech', .05, 'Software & AI'], ['trans', 'trans', .04, 'Rail & trucking'], ['fin', 'fin', .03, 'Financial services'],
           ['hosp', 'H', .03, 'American tourists']],
    },
  };

  // Listed companies (fictional) in each town
  DATA.companies = [
    { town: 'US', tk: 'PRE',  name: 'Permian Ridge Energy', s: 'oil',    beta: 0.9, p0: 42 },
    { town: 'US', tk: 'LBC',  name: 'Liberty Cloud AI',     s: 'tech',   beta: 1.35, p0: 118 },
    { town: 'US', tk: 'EGM',  name: 'Eagle Motors',         s: 'auto',   beta: 1.3, p0: 36 },
    { town: 'US', tk: 'FLB',  name: 'First Liberty Bank',   s: 'fin',    beta: 1.1, p0: 54 },
    { town: 'US', tk: 'HFT',  name: 'HealthFirst',          s: 'health', beta: 0.7, p0: 88 },
    { town: 'US', tk: 'MSR',  name: 'Main Street Retail',   s: 'retail', beta: 0.9, p0: 64 },
    { town: 'US', tk: 'KHB',  name: 'Keystone Homebuilders', s: 'constr', beta: 1.4, p0: 47 },
    { town: 'US', tk: 'GRD',  name: 'GridWorks Power',      s: 'util',   beta: 0.5, p0: 71 },
    { town: 'CA', tk: 'NSO',  name: 'Northern Sands Oil',   s: 'oil',    beta: 1.0, p0: 24 },
    { town: 'CA', tk: 'TNB',  name: 'True North Bank',      s: 'fin',    beta: 0.9, p0: 61 },
    { town: 'CA', tk: 'SHM',  name: 'Shield Gold & Copper', s: 'mining', beta: 0.9, p0: 33 },
    { town: 'CA', tk: 'BRL',  name: 'Boreal Lumber',        s: 'mining', beta: 1.2, p0: 52 },
    { town: 'CA', tk: 'MPT',  name: 'Maple Tech',           s: 'tech',   beta: 1.3, p0: 77 },
    { town: 'CA', tk: 'GLA',  name: 'Great Lakes Auto Parts', s: 'auto', beta: 1.3, p0: 41 },
    { town: 'CA', tk: 'LRR',  name: 'Laurentian Rail',      s: 'trans',  beta: 0.8, p0: 96 },
    { town: 'CA', tk: 'HYD',  name: 'Ridge Hydro',          s: 'util',   beta: 0.5, p0: 29 },
  ];

  // Historical news events (absolute month: year * 12 + month - 1). Shown only before the takeover date.
  const M = (y, m) => y * 12 + (m - 1);
  DATA.events = [
    [M(1996,12), 'US',   'Greenspan warns of "irrational exuberance" in stock prices.'],
    [M(1997,7),  'both', 'Asian financial crisis begins in Thailand and spreads across East Asia.'],
    [M(1998,8),  'both', 'Russia defaults. The loonie falls to a record low near 63 US cents as commodity prices slump.'],
    [M(1998,9),  'US',   'Hedge fund LTCM is rescued. The Fed cuts rates three times.'],
    [M(1998,12), 'both', 'Oil falls near $11 a barrel.'],
    [M(1999,1),  'both', 'The euro is launched.'],
    [M(2000,3),  'both', 'The dot-com bubble peaks. Nasdaq and Nortel start to collapse.'],
    [M(2001,1),  'US',   'The Fed starts cutting rates aggressively as the economy slows.'],
    [M(2001,3),  'US',   'US recession begins.'],
    [M(2001,9),  'both', 'September 11 attacks. Markets close for a week. Border delays hit trade.'],
    [M(2002,1),  'CA',   'The loonie hits its all-time low, about 62 US cents.'],
    [M(2002,7),  'US',   'WorldCom collapses after Enron. Stocks hit new lows.'],
    [M(2003,3),  'both', 'US-led invasion of Iraq. Oil spikes, then eases.'],
    [M(2003,5),  'CA',   'Mad cow disease found in Alberta. US border closes to Canadian beef.'],
    [M(2003,6),  'US',   'Fed funds rate cut to 1%, a 45-year low.'],
    [M(2004,6),  'US',   'Fed begins 17 straight quarter-point hikes.'],
    [M(2005,8),  'both', 'Hurricane Katrina. Oil spikes above $65.'],
    [M(2006,7),  'US',   'US house prices peak. The Fed holds at 5.25% after 17 straight hikes.'],
    [M(2007,2),  'US',   'Subprime lenders start to fail. HSBC warns of mortgage losses.'],
    [M(2007,8),  'both', 'Credit crunch: BNP Paribas freezes funds and Canada\'s asset-backed commercial paper market seizes up.'],
    [M(2007,9),  'both', 'The loonie reaches parity with the US dollar for the first time since 1976.'],
    [M(2007,12), 'US',   'US recession begins (dated later by the NBER).'],
    [M(2008,3),  'US',   'Bear Stearns is rescued by JPMorgan with Fed support.'],
    [M(2008,7),  'both', 'Oil peaks at $147 a barrel.'],
    [M(2008,9),  'both', 'Lehman Brothers fails and AIG is bailed out. Global financial crisis. The US dollar surges.'],
    [M(2008,12), 'both', 'Fed cuts to 0–0.25%. Oil falls below $40. GM and Chrysler get emergency loans from both governments.'],
    [M(2009,2),  'US',   'Congress passes the $787 billion Recovery Act.'],
    [M(2009,3),  'both', 'Stocks hit bottom. Fed starts large-scale bond buying (QE1). Bank of Canada cuts to 0.25%.'],
    [M(2009,6),  'US',   'GM files for bankruptcy. The recession officially ends.'],
    [M(2010,5),  'both', 'Greek debt crisis. Euro-area bailout. Stocks fall 15%.'],
    [M(2010,6),  'CA',   'Bank of Canada is the first G7 central bank to raise rates after the crisis.'],
    [M(2010,11), 'US',   'Fed launches QE2.'],
    [M(2011,8),  'US',   'S&P downgrades US government debt. Stocks fall sharply.'],
    [M(2012,9),  'US',   'Fed launches open-ended QE3.'],
    [M(2013,5),  'both', '"Taper tantrum": bond yields jump on talk of slowing QE.'],
    [M(2014,6),  'both', 'Oil peaks above $105 and starts to slide as US shale output booms.'],
    [M(2014,11), 'both', 'OPEC refuses to cut output. Oil collapses.'],
    [M(2015,1),  'CA',   'Bank of Canada surprises with a rate cut to cushion the oil shock.'],
    [M(2015,7),  'CA',   'Second Bank of Canada cut. Canada slips into a mild technical recession.'],
    [M(2015,12), 'US',   'Fed raises rates for the first time since 2006.'],
    [M(2016,1),  'both', 'Oil falls below $30. The loonie drops to 70 US cents and Alberta enters recession.'],
    [M(2016,5),  'CA',   'Fort McMurray wildfire shuts oil sands output for weeks.'],
    [M(2016,6),  'both', 'UK votes to leave the EU. Markets wobble, then recover.'],
    [M(2016,11), 'both', 'Donald Trump wins the US election. Stocks rally on tax-cut hopes. OPEC agrees to cut output.'],
    [M(2016,12), 'US',   'Fed raises rates for only the second time since 2008.'],
    [M(2017,7),  'CA',   'Bank of Canada raises rates for the first time in seven years.'],
    [M(2017,8),  'both', 'NAFTA renegotiation begins.'],
    [M(2017,12), 'US',   'Tax Cuts and Jobs Act cuts the corporate tax rate from 35% to 21%.'],
    [M(2018,6),  'both', 'US 25% steel and 10% aluminum tariffs hit Canada. Canada retaliates dollar for dollar.'],
    [M(2018,10), 'both', 'USMCA/CUSMA agreed. Canadian heavy oil (WCS) trades $45 below WTI as pipelines fill up.'],
    [M(2018,12), 'both', 'Stocks fall nearly 20% in Q4. Alberta orders oil production cuts.'],
    [M(2019,5),  'both', 'US lifts steel and aluminum tariffs on Canada; Canada drops its counter-tariffs.'],
    [M(2019,7),  'US',   'Fed cuts rates for the first time since 2008 ("mid-cycle adjustment").'],
    [M(2020,1),  'both', 'USMCA/CUSMA signed into law. A new coronavirus spreads in China.'],
    [M(2020,3),  'both', 'COVID-19 pandemic: lockdowns, stocks crash 34%, Fed and BoC cut to near zero.'],
    [M(2020,4),  'both', 'WTI futures briefly trade below zero. US unemployment jumps to 14.8%, Canada 13%.'],
    [M(2020,5),  'both', 'CARES Act cheques and Canada\'s CERB support incomes; saving rates hit records.'],
    [M(2020,11), 'both', 'Vaccines prove effective. Stocks rally to records.'],
    [M(2021,1),  'both', 'COVID-19 vaccine rollout begins. Both economies are still partly locked down.'],
    [M(2021,3),  'US',   'American Rescue Plan ($1.9T) passes. $1,400 stimulus checks push the saving rate to 26%.'],
    [M(2021,4),  'CA',   'Third-wave lockdowns in Ontario. Canadian Q2 GDP contracts.'],
    [M(2021,5),  'CA',   'Lumber prices hit record highs, lifting the forestry sector.'],
    [M(2021,6),  'both', 'Global chip shortage cuts auto output in Michigan and Ontario.'],
    [M(2021,11), 'US',   '$1.2T Infrastructure Investment & Jobs Act signed.'],
    [M(2022,2),  'both', 'Russia invades Ukraine. Oil spikes above $100/bbl.'],
    [M(2022,3),  'both', 'Fed and Bank of Canada begin raising rates.'],
    [M(2022,6),  'both', 'Inflation peaks: US CPI 9.1%, Canada 8.1%. WTI tops $115.'],
    [M(2022,7),  'CA',   'Bank of Canada hikes 100 bp in one meeting.'],
    [M(2022,8),  'US',   'CHIPS Act and Inflation Reduction Act signed. Factory construction boom follows.'],
    [M(2022,10), 'both', 'Equity bear market bottoms. S&P 500 down 25% from peak.'],
    [M(2022,11), 'both', 'ChatGPT launches and starts the AI investment wave.'],
    [M(2022,12), 'CA',   'Canadian home prices are down more than 12% from the February peak.'],
    [M(2023,3),  'US',   'Silicon Valley Bank collapses. Regional bank stress spreads.'],
    [M(2023,7),  'both', 'Rates peak: Fed at 5.25–5.50%, BoC at 5.00%.'],
    [M(2023,10), 'both', 'US 10-year yield touches 5%. Global bond rout.'],
    [M(2024,1),  'CA',   'Canada caps international student permits. Population growth starts to slow.'],
    [M(2024,5),  'CA',   'Trans Mountain pipeline expansion opens. The WCS discount narrows.'],
    [M(2024,6),  'CA',   'Bank of Canada is the first G7 central bank to cut rates.'],
    [M(2024,9),  'US',   'Fed cuts 50 bp. Easing cycle begins.'],
    [M(2024,10), 'CA',   'Canada sharply cuts immigration targets for 2025–2027.'],
    [M(2025,2),  'both', 'US announces 25% tariffs on Canada (10% on energy). USD/CAD hits 1.45.'],
    [M(2025,3),  'both', 'Tariffs take effect; CUSMA-compliant goods are exempt. Canada retaliates. Steel/aluminum tariffs at 25%.'],
    [M(2025,4),  'both', '"Liberation Day" global tariffs. Stocks fall ~19% from peak and auto tariffs hit Ontario.'],
    [M(2025,6),  'both', 'Steel/aluminum tariffs doubled to 50%. LNG Canada ships its first cargo.'],
    [M(2025,8),  'both', 'US raises the tariff on non-CUSMA Canadian goods to 35%. Softwood lumber duties climb.'],
    [M(2025,9),  'both', 'Canada drops most retaliatory tariffs. Fed resumes cuts. BoC cuts to 2.50%.'],
    [M(2025,10), 'both', 'Gold tops $4,000 and the TSX hits records on miners. BoC cuts to 2.25%. US government shutdown.'],
  ];

  // Gross general-government debt (fraction of GDP) at the start of each year, used as the starting debt when a run
  // starts before 2021. IMF WEO ratios rescaled so that Jan 2021 matches the model's calibrated debt0.
  DATA.debtRatio = {
    US: K([[1996,1,0.64],[1997,1,0.615],[1998,1,0.59],[1999,1,0.555],[2000,1,0.51],[2001,1,0.485],[2002,1,0.505],[2003,1,0.535],[2004,1,0.57],[2005,1,0.59],[2006,1,0.585],[2007,1,0.59],[2008,1,0.67],[2009,1,0.79],[2010,1,0.87],[2011,1,0.91],[2012,1,0.94],[2013,1,0.955],[2014,1,0.955],[2015,1,0.96],[2016,1,0.97],[2017,1,0.98],[2018,1,0.98],[2019,1,0.99],[2020,1,1.00],[2021,1,1.20]]),
    CA: K([[1996,1,0.98],[1997,1,0.93],[1998,1,0.905],[1999,1,0.87],[2000,1,0.78],[2001,1,0.79],[2002,1,0.77],[2003,1,0.74],[2004,1,0.70],[2005,1,0.685],[2006,1,0.68],[2007,1,0.645],[2008,1,0.665],[2009,1,0.765],[2010,1,0.785],[2011,1,0.79],[2012,1,0.825],[2013,1,0.83],[2014,1,0.825],[2015,1,0.88],[2016,1,0.89],[2017,1,0.88],[2018,1,0.86],[2019,1,0.85],[2020,1,0.85],[2021,1,1.13]]),
  };

  // ---------------- 1996–2020 history (for runs that start before 2021) ----------------
  const ACT = global.ECO_ACTUALS || (typeof require !== 'undefined' ? require('./actuals.js') : null);
  // put monthly FRED values in front of a keyframe list, for months before its first keyframe
  function before(keys, monthly, f = (v) => v) {
    if (!ACT || !monthly) return keys;
    const [y0, m0] = monthly.start.split('-').map(Number), t0 = keys[0][0] - 1e-9;
    const pre = [];
    monthly.values.forEach((v, i) => { const t = y0 + (m0 - 1 + i) / 12; if (t >= 1996 && t < t0) pre.push([t, f(v, i)]); });
    return pre.concat(keys);
  }
  const hand = (pts, keys) => K(pts).filter(([t]) => t < keys[0][0] - 1e-9).concat(keys);
  if (ACT) {
    const A = ACT.monthly, Q = ACT.quarterly;
    // quarterly real GDP growth (SAAR) for 1996–2019; 2020 stays as calibrated
    for (const [c, q] of [['US', Q.us_gdp], ['CA', Q.ca_gdp]]) { const y0 = +q.start.slice(0, 4); for (let y = y0; y <= 2019; y++) DATA.gdpQ[c][y] = q.values.slice((y - y0) * 4, (y - y0) * 4 + 4); }
    DATA.gdpQ.US[1995] = [1.3, 0.9, 3.3, 2.8]; DATA.gdpQ.CA[1995] = [2.0, -0.4, 1.8, 1.6]; // Q4 1995 seeds the first month
    DATA.cpi.US = before(DATA.cpi.US, A.us_cpi); DATA.cpi.CA = before(DATA.cpi.CA, A.ca_cpi);
    DATA.unemp.US = before(DATA.unemp.US, A.us_u); DATA.unemp.CA = before(DATA.unemp.CA, A.ca_u);
    DATA.policy.US = before(DATA.policy.US, A.fed); DATA.policy.CA = before(DATA.policy.CA, A.boc);
    DATA.y10.US = before(DATA.y10.US, A.us_y10); DATA.y10.CA = before(DATA.y10.CA, A.ca_y10);
    DATA.mortSpread.US = before(DATA.mortSpread.US, A.us_mort, (v, i) => v - A.us_y10.values[i]);
    DATA.mortSpread.CA = hand([[1996,1,1.5],[2006,1,1.4],[2008,10,2.2],[2009,6,1.9],[2011,1,1.6],[2015,1,1.5],[2020,12,1.4]], DATA.mortSpread.CA); // approx.
    DATA.wti = before(DATA.wti, A.wti);
    DATA.fx = before(DATA.fx, A.fx);
    DATA.hpi.US = before(DATA.hpi.US, A.us_hpi);
    DATA.saving.US = before(DATA.saving.US, A.us_saving);
    // commodity indices rescaled to the model's Jan 2021 = 100 (copper for metals, IMF food index for farm prices)
    const jan21 = (s) => s.values[(2021 - +s.start.slice(0, 4)) * 12 + 1 - +s.start.slice(5, 7)];
    DATA.metals = before(DATA.metals, A.copper, (v) => v / jan21(A.copper) * 100);
    DATA.ag = before(DATA.ag, A.food, (v) => v / jan21(A.food) * 100);
    // Canadian house prices: BIS quarterly index, % change from a year earlier, at the first month of each quarter
    const qy0 = +Q.ca_hpi.start.slice(0, 4);
    const caH = Q.ca_hpi.values.slice(0, (2021 - qy0) * 4).map((v, i) => [qy0 + Math.floor(i / 4), (i % 4) * 3 + 1, v]);
    DATA.hpi.CA = hand(caH, DATA.hpi.CA);
    // US dollar against other advanced-economy currencies excluding Canada (log-removes CAD's ~30% weight from the
    // Fed's AFE index; before 2006 the major-currencies index), monthly; used by the exchange-rate equation
    const ty0 = (srs) => +srs.start.slice(0, 4) + (+srs.start.slice(5, 7) - 1) / 12;
    DATA.usd = A.usd.values.map((v, i) => [ty0(A.usd) + i / 12, Math.exp((Math.log(v) - 0.3 * Math.log(A.fx.values[i])) / 0.7)]);
    DATA.vix = A.vix.values.map((v, i) => [ty0(A.vix) + i / 12, v]);
    // "events-aware" backtests (EcoEngine.setPeriod({known: true})): after the takeover the model is told the actual
    // path of things no macro model can forecast (world prices, the world dollar, fiscal and trade policy,
    // population) and the critical events below, and has to work out the rest itself
    const mk = (srs, f = (v) => v) => { const [y0, m0] = srs.start.split('-').map(Number); return srs.values.map((v, i) => [y0 + (m0 - 1 + i) / 12, f(v)]); };
    DATA.known = { wti: mk(A.wti), metals: mk(A.copper, (v) => v / jan21(A.copper) * 100), ag: mk(A.food, (v) => v / jan21(A.food) * 100) };
    // S&P 500: approx. month-start levels for 1996–Nov 2016, FRED from Dec 2016, the calibrated 2020 table after
    const spx2020 = [3230, 3225, 2954, 2585, 2912, 3044, 3100, 3271, 3500, 3363, 3270, 3622];
    DATA.spx = K([[1996,1,616],[1996,7,670],[1996,12,757],[1997,6,885],[1997,10,950],[1997,12,970],[1998,7,1186],[1998,8,1120],[1998,9,957],
      [1998,12,1190],[1999,6,1372],[1999,12,1428],[2000,3,1366],[2000,9,1520],[2000,12,1320],[2001,3,1240],[2001,9,1133],[2001,10,1040],[2001,12,1139],
      [2002,7,989],[2002,10,815],[2002,12,936],[2003,3,841],[2003,6,963],[2003,12,1058],[2004,6,1120],[2004,12,1173],[2005,6,1191],[2005,12,1249],[2006,1,1248],[2006,5,1310],[2006,7,1270],[2006,12,1400],[2007,3,1406],[2007,7,1503],[2007,10,1527],[2008,1,1447],[2008,3,1331],
      [2008,5,1386],[2008,7,1280],[2008,9,1283],[2008,10,1164],[2008,11,968],[2008,12,896],[2009,3,735],[2009,6,920],[2009,9,1020],[2009,12,1095],
      [2010,4,1180],[2010,7,1030],[2010,12,1180],[2011,4,1330],[2011,8,1290],[2011,10,1130],[2011,12,1245],[2012,4,1408],[2012,6,1310],[2012,12,1420],
      [2013,5,1597],[2013,9,1640],[2013,12,1805],[2014,2,1782],[2014,7,1973],[2014,10,1946],[2014,12,2067],[2015,1,2059],[2015,4,2068],[2015,7,2063],[2015,9,1972],[2015,10,1920],[2015,12,2080],[2016,1,2044],[2016,2,1940],
      [2016,4,2060],[2016,7,2099],[2016,10,2168],[2016,11,2126]])
      .concat(A.spx.values.slice(0, 37).map((v, i) => [2016 + (11 + i) / 12, v]))
      .concat(spx2020.map((v, i) => [2020 + i / 12, v])).concat(DATA.spx);
  }
  // series without a FRED source: rounded published figures (approx.)
  const tsx2020 = [17063, 17318, 16263, 13379, 14781, 15193, 15515, 16169, 16514, 16121, 15581, 17190];
  DATA.tsx = K([[1996,1,4714],[1996,12,5927],[1997,9,7100],[1997,12,6699],[1998,4,7600],[1998,8,5530],[1998,12,6486],[1999,12,8414],[2000,8,11248],
    [2000,12,8934],[2001,9,6839],[2001,12,7688],[2002,7,6600],[2002,10,6249],[2002,12,6615],[2003,3,6343],[2003,12,8221],[2004,12,9247],[2005,6,10000],
    [2005,12,11272],[2006,1,11272],[2006,5,12204],[2006,7,11613],[2006,12,12750],[2007,6,14000],[2007,10,14100],[2008,1,13833],[2008,6,14625],
    [2008,9,12313],[2008,10,11753],[2008,11,9763],[2008,12,9271],[2009,3,8123],[2009,6,10370],[2009,12,11500],[2010,5,12000],[2010,12,13000],
    [2011,3,14116],[2011,6,13800],[2011,10,11600],[2011,12,12200],[2012,6,11500],[2012,12,12300],[2013,6,12300],[2013,12,13400],[2014,6,14700],
    [2014,9,15600],[2014,12,14700],[2015,1,14632],[2015,4,14902],[2015,7,14553],[2015,9,13859],[2015,12,13470],[2016,1,13010],[2016,2,12822],[2016,4,13494],
    [2016,7,14065],[2016,10,14726],[2017,1,15288],[2017,4,15548],[2017,7,15182],[2017,10,15635],[2018,1,16209],[2018,3,15442],[2018,7,16278],
    [2018,10,16073],[2018,12,15198],[2019,1,14323],[2019,4,16102],[2019,7,16382],[2019,10,16659],[2019,12,16878]])
    .concat(tsx2020.map((v, i) => [2020 + i / 12, v])).concat(DATA.tsx);
  DATA.wcsDisc = hand([[1996,1,-6],[1997,6,-6],[1998,12,-4],[1999,12,-6],[2000,6,-8],[2001,6,-12],[2002,6,-7],[2003,6,-8],[2004,6,-12],[2005,1,-17],[2005,12,-22],[2006,1,-21],[2006,8,-15],[2007,1,-20],[2007,12,-25],[2008,6,-20],[2008,12,-14],[2009,6,-8],[2010,6,-15],[2011,1,-21],
    [2011,6,-17],[2012,3,-28],[2012,9,-21],[2012,12,-35],[2013,6,-15],[2013,12,-35],[2014,6,-20],[2014,12,-14],[2015,1,-13],[2015,6,-7],[2015,12,-14],[2016,6,-13],[2016,12,-15],[2017,6,-11],[2017,12,-21],[2018,3,-25],[2018,6,-18],
    [2018,10,-43],[2018,11,-42],[2018,12,-21],[2019,1,-9],[2019,6,-11],[2019,12,-22],[2020,4,-12],[2020,6,-9],[2020,12,-12]], DATA.wcsDisc);
  DATA.saving.CA = hand([[1996,1,7.0],[1999,1,4.0],[2001,1,5.0],[2004,1,3.0],[2005,6,2.5],[2006,1,2.5],[2008,1,3.5],[2009,6,5.5],[2010,6,4.5],[2012,1,5.0],[2014,1,4.0],[2015,1,4.5],[2016,1,3.0],[2017,1,2.0],[2019,12,2.0],[2020,2,3],[2020,5,27],[2020,8,14.5],[2020,11,12.5]], DATA.saving.CA);
  DATA.govSpend.US = hand([[1996,1,33.5],[2000,6,31.5],[2003,6,33.0],[2005,12,32.2],[2006,1,32.0],[2008,6,33.2],[2009,6,36.5],[2010,12,35.6],[2012,12,33.6],[2014,12,32.5],[2015,1,32.5],[2019,12,32.8],[2020,3,35],[2020,5,51],[2020,8,44],[2020,12,41]], DATA.govSpend.US);
  DATA.govSpend.CA = hand([[1996,1,44.0],[1998,1,41.0],[2000,6,38.5],[2003,6,38.5],[2005,12,37.5],[2006,1,37.5],[2008,6,37.8],[2009,6,41.5],[2010,12,41.0],[2012,12,39.5],[2014,12,38.4],[2015,1,38.5],[2019,12,39],[2020,3,41],[2020,5,57],[2020,8,50],[2020,12,47]], DATA.govSpend.CA);
  DATA.exports.US = hand([[1996,1,10.6],[2000,6,10.7],[2002,6,9.1],[2005,12,10.2],[2006,1,10.4],[2008,6,12.8],[2009,6,10.8],[2011,12,13.6],[2014,12,13.4],[2015,1,12.4],[2016,1,11.9],[2017,1,12.1],[2018,1,12.2],[2019,1,11.7],[2019,12,11.6],[2020,5,9.6],[2020,12,10.2]], DATA.exports.US);
  DATA.imports.US = hand([[1996,1,12.4],[2000,6,14.6],[2002,6,13.4],[2005,12,15.9],[2006,1,16.2],[2008,6,17.8],[2009,6,13.6],[2011,12,17.2],[2014,12,16.4],[2015,1,15.5],[2016,1,14.9],[2017,1,15.2],[2018,1,15.4],[2019,1,14.7],[2019,12,14.4],[2020,5,12.5],[2020,12,14.0]], DATA.imports.US);
  DATA.exports.CA = hand([[1996,1,38.0],[2000,6,44.5],[2003,6,37.5],[2005,12,36.5],[2006,1,36.0],[2008,6,35.0],[2009,6,28.5],[2011,12,30.8],[2014,12,31.8],[2015,1,31.5],[2016,1,30.9],[2017,1,31.0],[2018,1,32.0],[2019,12,32.0],[2020,5,27],[2020,12,29.5]], DATA.exports.CA);
  DATA.imports.CA = hand([[1996,1,34.5],[2000,6,40.0],[2003,6,34.0],[2005,12,33.5],[2006,1,33.2],[2008,6,33.8],[2009,6,30.8],[2011,12,32.5],[2014,12,34.0],[2015,1,33.8],[2016,1,33.4],[2017,1,33.2],[2018,1,33.7],[2019,12,33.4],[2020,5,30],[2020,12,31]], DATA.imports.CA);
  DATA.bilateral.US = hand([[1996,1,0.21],[2000,1,0.23],[2003,1,0.235],[2006,1,0.205],[2010,1,0.19],[2015,1,0.185],[2019,12,0.178],[2020,12,0.17]], DATA.bilateral.US);
  DATA.bilateral.CA = hand([[1996,1,0.81],[2000,1,0.87],[2003,1,0.86],[2006,1,0.81],[2010,1,0.74],[2014,1,0.76],[2015,1,0.76],[2019,12,0.75],[2020,12,0.74]], DATA.bilateral.CA);
  DATA.tariff.US = hand([[1996,1,2.2],[2000,1,1.7],[2006,1,1.5],[2018,1,1.5],[2018,10,2.3],[2019,10,2.8],[2020,6,2.6],[2020,12,2.4]], DATA.tariff.US);
  DATA.tariff.CA = hand([[1996,1,1.5],[2000,1,1.1],[2006,1,1.0],[2018,6,1.0],[2018,7,1.4],[2019,5,1.0],[2020,12,1.0]], DATA.tariff.CA);
  DATA.popGrowth.US = hand([[1996,1,1.2],[2000,1,1.15],[2002,1,1.0],[2005,1,0.95],[2006,1,0.95],[2009,1,0.88],[2011,1,0.72],[2014,1,0.74],[2015,1,0.75],[2017,1,0.65],[2019,1,0.5],[2020,1,0.4],[2020,12,0.2]], DATA.popGrowth.US);
  DATA.popGrowth.CA = hand([[1996,1,1.0],[1998,1,0.8],[2001,1,1.0],[2004,1,0.95],[2006,1,1.0],[2008,1,1.15],[2010,1,1.15],[2012,1,1.1],[2014,1,0.95],[2015,1,0.8],[2016,1,1.2],[2017,1,1.2],[2018,1,1.4],[2019,1,1.5],[2019,12,1.5],[2020,4,1.0],[2020,12,0.5]], DATA.popGrowth.CA);
  // 1996–2020 industry episodes (annualized growth adjustments, pp)
  DATA.sectorShocks.push(
    { s: 'tech',   town: 'US', from: 1997, to: 2000.2, adj: 8 },      // dot-com boom
    { s: 'tech',   town: 'CA', from: 1997, to: 2000.6, adj: 8 },      // Nortel and the telecom boom
    { s: 'tech',   town: 'US', from: 2000.25, to: 2002.5, adj: -15 }, // dot-com bust
    { s: 'tech',   town: 'CA', from: 2000.6, to: 2002.75, adj: -20 },
    { s: 'hosp',   town: 'US', from: 2001.7, to: 2002.1, adj: -25 },  // September 11 hits travel
    { s: 'agri',   town: 'CA', from: 2003.4, to: 2004.5, adj: -10 },  // BSE: US border closed to Canadian beef
    { s: 'constr', town: 'US', from: 2002, to: 2006, adj: 3 },        // US housing boom
    { s: 'constr', town: 'US', from: 2006.5, to: 2010.5, adj: -12 },  // US housing bust
    { s: 're',     town: 'US', from: 2007.5, to: 2010, adj: -3 },
    { s: 'fin',    town: 'US', from: 2008.6, to: 2009.5, adj: -15 },  // financial crisis
    { s: 'fin',    town: 'CA', from: 2008.7, to: 2009.3, adj: -6 },
    { s: 'auto',   town: 'US', from: 2008.7, to: 2009.5, adj: -60 },  // auto collapse and GM/Chrysler bankruptcies
    { s: 'auto',   town: 'CA', from: 2008.7, to: 2009.5, adj: -60 },
    { s: 'auto',   town: 'US', from: 2009.6, to: 2010.5, adj: 30 },
    { s: 'auto',   town: 'CA', from: 2009.6, to: 2010.5, adj: 30 },
    { s: 'mining', town: 'CA', from: 2006.4, to: 2009.5, adj: -6 },  // US housing bust hits Canadian lumber
    { s: 'manu',   town: 'CA', from: 2007, to: 2009.5, adj: -4 },    // the loonie at parity squeezes Ontario factories
    { s: 'oil',    town: 'CA', from: 2015, to: 2016.5, adj: -10 },   // oil-price collapse, investment cut
    { s: 'oil',    town: 'US', from: 2015, to: 2016.5, adj: -12 },
    { s: 'oil',    town: 'CA', from: 2018.8, to: 2019.3, adj: -12 },  // WCS discount blow-out and Alberta curtailment
    { s: 'mining', town: 'CA', from: 2018.45, to: 2019.4, adj: -4 }, // steel/aluminum tariffs
    { s: 'hosp',   town: 'US', from: 2020.17, to: 2020.45, adj: -150 }, // COVID lockdowns
    { s: 'hosp',   town: 'CA', from: 2020.17, to: 2020.45, adj: -150 },
    { s: 'hosp',   town: 'US', from: 2020.45, to: 2020.95, adj: 40 },
    { s: 'hosp',   town: 'CA', from: 2020.45, to: 2020.95, adj: 35 },
    { s: 'auto',   town: 'US', from: 2020.25, to: 2020.42, adj: -120 },
    { s: 'auto',   town: 'CA', from: 2020.25, to: 2020.42, adj: -120 },
    { s: 'auto',   town: 'US', from: 2020.42, to: 2020.9, adj: 60 },
    { s: 'auto',   town: 'CA', from: 2020.42, to: 2020.9, adj: 60 },
    { s: 'oil',    town: 'US', from: 2020.25, to: 2020.6, adj: -40 },
    { s: 'oil',    town: 'CA', from: 2020.25, to: 2020.6, adj: -30 },
  );

  // Critical events: shocks that are not caused by anything inside the model (financial panics, pandemics). In an
  // events-aware backtest the model is told when they happened and how big the hit to output was in those
  // quarters: the published real-GDP growth minus normal growth (2% US, 1.8% Canada). Everything that follows from
  // them (unemployment, inflation, interest rates, the exchange rate, the recovery) is left to the model.
  DATA.critical = [
    { from: [2001, 1], to: [2001, 4], name: 'Dot-com bust and September 11', text: 'Dot-com bust and the September 11 attacks: business investment collapses.' },
    // after a banking crisis, households and banks pay down debt for years and recoveries are slow (Reinhart and
    // Rogoff, 2009; Jordà, Schularick and Taylor, 2013): a growth drag fading over 4 years in the US, where the
    // banks and housing failed; much smaller in Canada, whose banks did not
    { from: [2008, 3], to: [2009, 2], name: 'Global financial crisis', text: 'Global financial crisis: credit freezes, world trade collapses, output falls.',
      drag: { US: -1.2, CA: -0.3 }, dragYears: 4 },
    { from: [2020, 1], to: [2020, 4], name: 'COVID-19 lockdowns and reopening', text: 'COVID-19: lockdowns shut much of the economy, then a fast partial reopening.' },
    // pandemic shortages (chips, shipping, goods demand): extra inflation in pp, roughly the size published
    // decompositions attribute to shortages and supply-chain pressure (e.g. Bernanke and Blanchard, 2023)
    { name: 'Pandemic supply-chain shortages', infl: {
      US: K([[2021,3,0],[2021,9,1.5],[2022,6,2.5],[2022,12,1.5],[2023,6,0.5],[2023,12,0]]),
      CA: K([[2021,3,0],[2021,9,1.0],[2022,6,2.0],[2022,12,1.2],[2023,6,0.4],[2023,12,0]]) } },
  ];
  DATA.trendGrowth = { US: 2.0, CA: 1.8 };

  global.ECO_DATA = DATA;
  if (typeof module !== 'undefined') module.exports = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
