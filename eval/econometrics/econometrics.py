"""Econometric checks behind EcoSim's exchange-rate and interest-rate equations.

Downloads monthly FRED data from 1970 (cached in eval/econometrics/.cache), runs standard time-series tests and
out-of-sample forecast comparisons, and writes docs/ECONOMETRICS.md.

    python3 -m venv .venv && .venv/bin/pip install -r eval/econometrics/requirements.txt
    .venv/bin/python eval/econometrics/econometrics.py

Rule used throughout: anything a forecast uses must be known at the forecast origin. Coefficients are either
estimated on 1976-1995 only (before every EcoSim backtest decade) or re-estimated at each origin on past data.
"""
import datetime
import io
import os
import urllib.request
import warnings

import numpy as np
import pandas as pd
import statsmodels.api as sm
from statsmodels.tsa.stattools import adfuller, kpss
from statsmodels.tsa.vector_ar.vecm import coint_johansen

warnings.filterwarnings('ignore')
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache')
OUT = os.path.join(HERE, '..', '..', 'docs', 'ECONOMETRICS.md')
SERIES = {
    'EXCAUS': 'USD/CAD, Canadian dollars per US dollar',
    'TWEXMMTH': 'US dollar vs major currencies (1973-2019)',
    'DTWEXAFEGS': 'US dollar vs advanced-economy currencies (2006-)',
    'FEDFUNDS': 'Effective federal funds rate',
    'IRSTCI01CAM156N': 'Canada overnight rate (1975-)',
    'IR3TIB01CAM156N': 'Canada 3-month interbank rate (fills gaps)',
    'GS10': 'US 10-year Treasury yield',
    'IRLTLT01CAM156N': 'Canada 10-year government bond yield',
    'WTISPLC': 'WTI crude oil, US$ per barrel',
    'CPIAUCSL': 'US CPI', 'CPILFESL': 'US core CPI', 'CANCPIALLMINMEI': 'Canada CPI',
    'UNRATE': 'US unemployment rate', 'LRUNTTTTCAM156S': 'Canada unemployment rate',
}


def fred(sid):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, sid + '.csv')
    if not os.path.exists(path):
        url = f'https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}&cosd=1970-01-01'
        with urllib.request.urlopen(url, timeout=60) as r:
            open(path, 'wb').write(r.read())
    x = pd.read_csv(path, na_values='.')
    x.columns = ['date', sid]
    x['date'] = pd.to_datetime(x['date'])
    return x.set_index('date')[sid].astype(float).resample('MS').mean()


def load():
    s = {k: fred(k) for k in SERIES}
    df = pd.DataFrame({
        'fx': s['EXCAUS'], 'tw': s['TWEXMMTH'], 'afe': s['DTWEXAFEGS'], 'fed': s['FEDFUNDS'],
        'boc': s['IRSTCI01CAM156N'].fillna(s['IR3TIB01CAM156N']), 'us10': s['GS10'], 'ca10': s['IRLTLT01CAM156N'],
        'wti': s['WTISPLC'], 'uscpi': s['CPIAUCSL'], 'uscore': s['CPILFESL'], 'cacpi': s['CANCPIALLMINMEI'],
        'usu': s['UNRATE'], 'cau': s['LRUNTTTTCAM156S']})
    j = pd.Timestamp('2006-01-01')
    df['dx'] = np.where(df.index < j, df.tw * df.loc[j, 'afe'] / df.loc[j, 'tw'], df.afe)  # spliced dollar index
    df['lfx'] = np.log(df.fx)
    df['lusd'] = (np.log(df.dx) - 0.3 * df.lfx) / 0.7  # dollar index with Canada's ~30% weight taken out
    df['loil'] = np.log(df.wti)
    df['pus'] = 100 * np.log(df.uscpi).diff(12)
    df['pusc'] = 100 * np.log(df.uscore).diff(12)
    df['pca'] = 100 * np.log(df.cacpi).diff(12)
    df['sd'] = (df.fed - df.boc).interpolate()
    df['ld'] = df.us10 - df.ca10
    df['q'] = df.lfx - (np.log(df.uscpi) - np.log(df.cacpi))  # real exchange rate
    return df.loc['1975':]


def rmse(e):
    e = np.asarray(e, float)
    return float(np.sqrt(np.mean(e ** 2))) if len(e) else float('nan')


def table(head, rows):
    out = ['| ' + ' | '.join(head) + ' |', '|' + '---|' * len(head)]
    out += ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows]
    return '\n'.join(out)


def unit_roots(df):
    rows = []
    names = {'lfx': 'log USD/CAD', 'lusd': 'log US dollar index (ex-Canada)', 'loil': 'log WTI', 'fed': 'Fed funds rate',
             'boc': 'BoC overnight rate', 'us10': 'US 10-year yield', 'ca10': 'Canada 10-year yield', 'sd': 'Fed minus BoC',
             'usu': 'US unemployment', 'cau': 'Canada unemployment'}
    for c, n in names.items():
        x = df[c].loc['1976':].dropna()
        a, k, d = adfuller(x, autolag='AIC')[1], kpss(x, regression='c', nlags='auto')[1], adfuller(x.diff().dropna(), autolag='AIC')[1]
        verdict = 'stationary' if a < 0.05 and k > 0.05 else ('unit root (random-walk-like)' if a >= 0.05 and k <= 0.05 else 'unclear (tests disagree)')
        rows.append([n, f'{a:.3f}', f'{k:.3f}{"+" if k >= 0.1 else ""}', f'{d:.3f}', verdict])
    return table(['Series (monthly, 1976–2026)', 'ADF p (H0: unit root)', 'KPSS p (H0: stationary)', 'ADF p, first difference', 'Reading'], rows)


def johansen(df):
    rows = []
    for a, b in [('1976', '1995'), ('1986', '2005'), ('1996', '2016'), ('2006', '2026'), ('1976', '2026')]:
        d = df.loc[a:b, ['lfx', 'lusd', 'loil']].dropna()
        r = coint_johansen(d.values, det_order=0, k_ar_diff=2)
        v = np.real(r.evec[:, 0] / r.evec[0, 0])
        rows.append([f'{a}–{b}', f'{r.lr1[0]:.1f}', f'{r.cvt[0, 1]:.1f}', 'yes' if r.lr1[0] > r.cvt[0, 1] else 'no',
                     f'{-v[1]:+.2f}', f'{-v[2]:+.2f}'])
    return table(['Sample', 'Trace statistic (rank 0)', '5% critical value', 'Cointegrated?', 'USD/CAD on dollar', 'USD/CAD on oil'], rows)


def fx_sensitivity(df):
    rows = []
    for a, b in [('1976', '1995'), ('1996', '2005'), ('2006', '2026')]:
        for h in [12, 60]:
            d = pd.DataFrame({k: df[v].shift(-h) - df[v] for k, v in [('fx', 'lfx'), ('usd', 'lusd'), ('oil', 'loil'), ('ld', 'ld')]}).loc[a:b].dropna()
            m = sm.OLS(d.fx, d[['usd', 'oil', 'ld']]).fit(cov_type='HAC', cov_kwds={'maxlags': h})
            rows.append([f'{a}–{b}', h, f'{m.params.usd:.2f} ({m.bse.usd:.2f})', f'{m.params.oil:.3f} ({m.bse.oil:.3f})',
                         f'{m.params.ld:+.3f} ({m.bse.ld:.3f})', f'{m.rsquared:.2f}'])
    return table(['Sample', 'Horizon (months)', 'Dollar index', 'Oil', '10-year yield gap (US−CA)', 'R²'], rows)


def fx_conditional(df):
    """USD/CAD given the actual future path of its drivers (EcoSim's events-aware mode)."""
    H = [12, 36, 60, 120]
    origins = pd.date_range('1986-01-01', '2025-01-01', freq='12MS')
    models = ['No change', 'EcoSim equation (dollar + oil)', 'Previous EcoSim equation (+ policy-rate gap)', 'Regression on past 25 years, re-estimated each origin']
    res = {k: {h: [] for h in H} for k in models}
    dec = {h: [] for h in H}
    for o in origins:
        i0 = df.index.get_loc(o) - 1
        base = df.iloc[i0 - 2:i0 + 1].mean()
        lfx0 = np.log(df.fx.iloc[i0 - 2:i0 + 1].mean())
        tr = df.loc[str(o.year - 25):o - pd.DateOffset(months=1)]
        for h in H:
            if i0 + h >= len(df):
                continue
            t = df.iloc[i0 + h]
            act = t.fx
            dec[h].append(o.year)
            res['No change'][h].append(df.fx.iloc[i0] - act)
            f = lfx0 + 0.7 * (t.lusd - base.lusd) - 0.1 * (t.loil - base.loil)
            res['EcoSim equation (dollar + oil)'][h].append(np.exp(f) - act)
            res['Previous EcoSim equation (+ policy-rate gap)'][h].append(np.exp(f + 0.04 * (t.sd - base.sd)) - act)
            he = min(h, 24)
            y = tr.lfx.shift(-he) - tr.lfx
            Z = pd.concat([tr[c].shift(-he) - tr[c] for c in ['lusd', 'loil', 'sd']], axis=1).dropna()
            b = sm.OLS(y.loc[Z.index], Z).fit().params.values
            f = lfx0 + b @ np.array([t[c] - base[c] for c in ['lusd', 'loil', 'sd']])
            res['Regression on past 25 years, re-estimated each origin'][h].append(np.exp(f) - act)
    rows = [[k] + [f'{rmse(v[h]):.3f}' for h in H] for k, v in res.items()]
    t1 = table(['Model (drivers known)'] + [f'{h} months' for h in H], rows)
    rows = []
    for k, v in res.items():
        r = [k]
        for a in [1986, 1996, 2006, 2016]:
            sel = [i for i, y in enumerate(dec[60]) if a <= y < a + 10]
            r.append(f'{rmse([v[60][i] for i in sel]):.3f}')
        rows.append(r)
    t2 = table(['Model, 5 years ahead', 'Origins 1986–95', '1996–2005', '2006–15', '2016–21'], rows)
    return t1, t2


def fx_blind(df):
    """USD/CAD with nothing known after the origin. Coefficients re-estimated at each origin on data from 1976."""
    df = df.copy()
    gap = lambda u: u - u.rolling(120, min_periods=60).mean()
    df['taylor'] = 1.5 * (df.pus - df.pca) - (gap(df.usu) - gap(df.cau))
    df['fv'] = df.lfx - 0.7 * df.lusd + 0.1 * df.loil
    H = [12, 36, 60]
    origins = pd.date_range('1991-01-01', '2025-01-01', freq='3MS')
    names = ['No change', 'Purchasing-power parity reversion', 'Dollar/oil fair-value reversion', 'Taylor-rule fundamentals']
    res = {k: {h: [] for h in H} for k in names}
    for o in origins:
        i0 = df.index.get_loc(o) - 1
        tr = df.iloc[:i0 + 1]
        for h in H:
            if i0 + h >= len(df):
                continue
            act = df.lfx.iloc[i0 + h] - df.lfx.iloc[i0]
            res['No change'][h].append(-act)
            y = tr.lfx.shift(-h) - tr.lfx
            for name, x, x0 in [
                ('Purchasing-power parity reversion', tr.q - tr.q.expanding().mean(), tr.q.iloc[-1] - tr.q.mean()),
                ('Dollar/oil fair-value reversion', (tr.fv - tr.fv.rolling(120, min_periods=36).mean()).loc['1996':], tr.fv.iloc[-1] - tr.fv.iloc[-120:].mean()),
                ('Taylor-rule fundamentals', tr.taylor, tr.taylor.iloc[-1]),
            ]:
                d = pd.DataFrame({'y': y, 'x': x}).dropna()
                b = sm.OLS(d.y, d[['x']]).fit().params.x if len(d) > 36 else 0.0
                res[name][h].append(b * x0 - act)
    rows = [[k] + [f'{100 * rmse(v[h]):.2f}' for h in H] for k, v in res.items()]
    return table(['Blind forecast (origins every quarter 1991–2025)', '12 months', '36 months', '60 months'], rows)


def rates_blind(df):
    """Average policy rate / 10-year yield over the next 5 years: is anything better than no change?
    Trained on origins 1976-1991 (outcomes end by 1996), tested on 1997-2021."""
    rows = []
    for c, pol, y10, pi in [('US', 'fed', 'us10', 'pus'), ('Canada', 'boc', 'ca10', 'pca')]:
        H = 60
        fut = lambda s: sum(s.shift(-k) for k in range(1, H + 1)) / H
        d = pd.DataFrame({'p0': df[pol], 'y0': df[y10], 'pi0': df[pi]})
        d['spr'] = d.y0 - d.p0
        d['pf'], d['yf'] = fut(df[pol]), fut(df[y10])
        d = d.dropna()
        tr, te = d.loc['1976':'1991'], d.loc['1997':'2021']
        for tgt, base, lab in [('pf', 'p0', 'policy rate'), ('yf', 'y0', '10-year yield')]:
            e_rw = te[base] - te[tgt]
            m = sm.OLS(tr[tgt], sm.add_constant(tr[['p0', 'y0', 'pi0']])).fit()
            e_lv = m.predict(sm.add_constant(te[['p0', 'y0', 'pi0']], has_constant='add')) - te[tgt]
            m2 = sm.OLS(tr[tgt] - tr[base], tr[['spr']]).fit()
            e_sp = te[base] + m2.predict(te[['spr']]) - te[tgt]
            rows.append([f'{c} {lab}', f'{rmse(e_rw):.2f}', f'{rmse(e_lv):.2f}', f'{rmse(e_sp):.2f}'])
    return table(['Average over the next 5 years (test origins 1997–2021)', 'No change', 'Levels regression (rate, yield, inflation)', 'Change predicted by the yield-curve slope'], rows)


def yield_links(df):
    rows = []
    for a, b in [('1976', '1995'), ('1996', '2026')]:
        r = [f'{a}–{b}']
        for pol, y in [('fed', 'us10'), ('boc', 'ca10')]:
            for h in [12, 60]:
                d = pd.DataFrame({'dy': df[y].shift(-h) - df[y], 'dp': df[pol].shift(-h) - df[pol]}).loc[a:b].dropna()
                m = sm.OLS(d.dy, d[['dp']]).fit(cov_type='HAC', cov_kwds={'maxlags': h})
                r.append(f'{m.params.dp:.2f} ({m.bse.dp:.2f})')
        d = pd.DataFrame({'dc': df.ca10.shift(-12) - df.ca10, 'du': df.us10.shift(-12) - df.us10, 'dp': df.boc.shift(-12) - df.boc}).loc[a:b].dropna()
        m = sm.OLS(d.dc, d[['du', 'dp']]).fit()
        r.append(f'{m.params.du:.2f} / {m.params.dp:.2f} (R² {m.rsquared:.2f})')
        rows.append(r)
    t1 = table(['Sample', 'US 10y on Fed, 12 m', 'US 10y on Fed, 60 m', 'CA 10y on BoC, 12 m', 'CA 10y on BoC, 60 m', 'CA 10y on US 10y / BoC, 12 m'], rows)
    rows = []
    for a, b in [('1977', '1990'), ('1996', '2021')]:
        for c, pol, y in [('US', 'fed', 'us10'), ('Canada', 'boc', 'ca10')]:
            r = [f'{a}–{b}', c]
            for sp in [0.04, 0.12, 0.3, 1.0]:
                errs = []
                for o in pd.date_range(a + '-01-01', b + '-01-01', freq='6MS'):
                    i0 = df.index.get_loc(o) - 1
                    y0, p0, u0 = df[y].iloc[i0], df[pol].iloc[i0], df.us10.iloc[i0]
                    yy = y0
                    for k in range(1, 61):
                        rr = df.iloc[i0 + k]
                        tgt = y0 + 0.45 * (rr[pol] - p0) if c == 'US' else y0 + 0.8 * (rr.us10 - u0) + 0.14 * (rr[pol] - p0)
                        yy += sp * (tgt - yy)
                        errs.append(abs(yy - rr[y]))
                r.append(f'{np.mean(errs):.2f}')
            rows.append(r)
    t2 = table(['Origins', 'Country', 'speed 0.04', '0.12 (EcoSim)', '0.3', '1.0'], rows)
    return t1, t2


def taylor_persistence(df):
    rows = []
    for c, pol, pi, u in [('US', 'fed', 'pusc', 'usu'), ('Canada', 'boc', 'pca', 'cau')]:
        gap = -2 * (df[u] - df[u].rolling(120, min_periods=60).mean())
        e = df[pol] - (0.5 + df[pi] + 0.5 * (df[pi] - 2) + 0.5 * gap)
        for a, b in [('1977', '1995'), ('1996', '2021')]:
            r = [c, f'{a}–{b}']
            for H in [12, 60]:
                fut = sum(e.shift(-k) for k in range(1, H + 1)) / H
                d = pd.DataFrame({'f': fut, 'e0': e}).loc[a:b].dropna()
                r.append(f'{sm.OLS(d.f, d[["e0"]]).fit().params.e0:.2f}')
            rows.append(r)
    return table(['Country', 'Origins', 'Share left after 1 year', 'Share left, 5-year average'], rows)


def worldbank(ind):
    """Annual Canada series from the World Bank's open API, cached."""
    import json
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, ind + '.json')
    if not os.path.exists(path):
        url = f'https://api.worldbank.org/v2/country/CAN/indicator/{ind}?format=json&per_page=100'
        with urllib.request.urlopen(url, timeout=60) as r:
            open(path, 'wb').write(r.read())
    return {int(x['date']): x['value'] for x in json.load(open(path))[1] if x['value'] is not None}


def oil_weight(df):
    """Does the oil effect on USD/CAD grow with oil's weight in Canada's economy, or with the direction of the move?
    Weight known at the time: the previous year's World Bank value. Fit on one period, test on the other."""
    fuel, rents = worldbank('TX.VAL.FUEL.ZS.UN'), worldbank('NY.GDP.PETR.RT.ZS')
    df = df.copy()
    df['fuel'] = [fuel.get(t.year - 1, np.nan) / 100 for t in df.index]
    last = max(rents)
    df['rents'] = [rents.get(min(t.year - 1, last), np.nan) / 100 for t in df.index]
    rows = []
    for h in [12, 36, 60]:
        d = pd.DataFrame({'fx': df.lfx.shift(-h) - df.lfx, 'usd': df.lusd.shift(-h) - df.lusd, 'oil': df.loil.shift(-h) - df.loil,
                          'fuel': df.fuel, 'rents': df.rents}).loc['1996':].dropna()
        d['oil_fuel'], d['oil_rents'] = d.oil * d.fuel, d.oil * d.rents
        d['dn'], d['up'] = d.oil.clip(upper=0), d.oil.clip(lower=0)
        tr, te = d.loc['1996':'2015'], d.loc['2016':]
        for name, X in [('One constant oil slope (EcoSim)', ['usd', 'oil']), ('Slope proportional to fuel share of exports', ['usd', 'oil_fuel']),
                        ('Slope proportional to oil rents / GDP', ['usd', 'oil_rents']), ('Separate slopes for oil falls and rises', ['usd', 'dn', 'up'])]:
            e1 = sm.OLS(tr.fx, tr[X]).fit().predict(te[X]) - te.fx
            e2 = sm.OLS(te.fx, te[X]).fit().predict(tr[X]) - tr.fx
            rows.append([name, h, f'{100 * rmse(e1):.2f}', f'{100 * rmse(e2):.2f}'])
    share = ' '.join(f"{y}: {fuel[y]:.0f}%" for y in [1996, 2000, 2005, 2008, 2014, 2016, 2019, 2022, 2025] if y in fuel)
    return table(['Oil slope', 'Horizon (months)', 'Fit 1996–2015, test 2016–2026', 'Fit 2016–2026, test 1996–2015'], rows), share


def main():
    df = load()
    fxc1, fxc2 = fx_conditional(df)
    yl1, yl2 = yield_links(df)
    ow, share = oil_weight(df)
    md = f"""# Econometric checks

_Generated by `eval/econometrics/econometrics.py` on {datetime.date.today()} from FRED monthly data since 1970
(see the script for series IDs). Python, pandas and statsmodels; the methods follow standard time-series practice:
unit-root and cointegration tests before regressions in levels, HAC standard errors for overlapping horizons, and
out-of-sample comparisons against "no change"._

**Rule.** A forecast may use only what was known at its starting date. Coefficients are either estimated on
**1976–1995**, before every EcoSim backtest decade, or re-estimated at each starting date on past data only.

## 1. What kind of series are these?

{unit_roots(df)}

Exchange rates, interest rates and bond yields all behave like random walks over these samples. Consequences for the
model: forecasts should start from where these series are at the takeover and model *changes* from there; a pull
back to a fixed long-run level (as EcoSim used to do for bond yields) is an assumption the data does not support.

## 2. Does USD/CAD share a long-run relationship with the US dollar and oil?

Johansen trace test on log USD/CAD, the log US dollar index (without Canada) and log WTI, two lags:

{johansen(df)}

Only in 2006–2026 does the test find a long-run relationship, and the coefficients move a lot between samples. It is
not stable enough to anchor a forecast to its *level*, so EcoSim's equation works in changes from the takeover
(section 3 shows the changes are stable from 1996 on).

## 3. How much do the dollar and oil move USD/CAD, and is it stable?

Change in log USD/CAD over h months regressed on the changes in the drivers (no constant; HAC standard errors):

{fx_sensitivity(df)}

- **Before 1996 the loonie did not follow the US dollar index or oil**: Canada was not yet a large oil exporter.
- **From 1996 the dollar and oil slopes are stable**: about 0.4–0.9 for the dollar and −0.10 for oil in both
  1996–2005 and 2006–2026. EcoSim uses 0.7 and −0.10, fitted on 2006–2026, so 1996–2005 independently confirms them.
- **The interest-rate gap is not stable**: it changes sign between 1996–2005 and 2006–2026. EcoSim no longer lets
  its own simulated rate gap move USD/CAD (only rate changes a user imposes in a scenario do).

## 4. USD/CAD when the drivers are known (EcoSim's events-aware mode)

Starting every January 1986–2025, USD/CAD is projected from its 3-month average before the start, given the
**actual** later path of the dollar index, oil and (for the previous equation) the Fed–BoC gap. RMSE in CAD per USD:

{fxc1}

Five years ahead, by decade of the starting date:

{fxc2}

With the right inputs the dollar-and-oil equation beats no change at every horizon, and the regression
re-estimated on past data does worse than the fixed equation beyond one year. Before 1996 (first column of the
second table) it barely beats no change, as section 3 predicts. The rate-gap version is better only when
fed the *actual* rate gap; in the full model the gap is simulated, and including it made every decade worse
(see docs/BACKTEST.md, "Many start dates").

## 5. USD/CAD with nothing known (blind)

Log-change RMSE ×100. Every coefficient re-estimated at each starting date on data from 1976 up to that date:

{fx_blind(df)}

The classic result (Meese and Rogoff, 1983; Rossi, 2013): no change is very hard to beat. Taylor-rule fundamentals
gain a little one year ahead, and purchasing-power parity a little five years ahead, but neither is reliable across
decades. EcoSim's blind forecast therefore stays close to no change.

## 6. Interest rates five years ahead

Rules estimated on 1976–1991 starting dates and tested on 1997–2021 (RMSE, percentage points):

{rates_blind(df)}

Rules in levels learn the high rates of the 1980s and fail badly later; the yield-curve slope at best ties no
change. No change is the benchmark to beat for rates as well, which is why the backtest
reports it for every variable.

## 7. How long yields move with policy rates (EcoSim's bond-yield equation)

Change in the 10-year yield on the change in the policy rate (HAC standard errors), and Canada's 10-year on the US
10-year and the Bank of Canada rate:

{yl1}

EcoSim uses the 1976–1995 values: **0.45** pt per point of policy change in the US; Canada's 10-year follows
**0.8** of the US 10-year's move plus **0.14** of the BoC's. The five-year links are close to their 1996–2026
values; one year ahead, long yields have followed policy less since 1996, especially in Canada.

Speed of adjustment: mean absolute error over 5 years of this equation fed the actual policy rates, by monthly
speed:

{yl2}

Fast adjustment fits best; EcoSim uses 0.12 a month because its own policy rates are noisier than the actual ones.

## 8. Can a central bank's past departure from its usual rule be carried forward?

Taylor-rule residual (policy rate minus 0.5 + inflation + 0.5×(inflation − 2) + 0.5×output gap from unemployment)
regressed forward on its value at the start:

{taylor_persistence(df)}

The persistence differs a lot between periods and countries, so a full, permanent carry-forward (an "intercept
correction") would be risky. EcoSim carries half of the residual at the takeover, fading with a 3-year time constant
(about a quarter of it on average over five years, inside the range above). In the fourteen-start backtest this
lowered Bank of Canada errors in both modes and left the Fed about unchanged.

## 9. Does oil matter more when oil is a bigger part of Canada's economy?

From 2013 to 2016 USD/CAD rose from parity to 1.42 and EcoSim, given the actual oil price and US dollar, reached
only about 1.25 (docs/BACKTEST.md). One explanation: the oil effect was stronger then (about −0.15 in 2006–2015,
against −0.10 in the model) because oil weighed more in the economy. Tested with the World Bank's annual fuel share
of Canada's merchandise exports ({share}) and oil rents as a share of GDP, each taken from the year before, and with
separate slopes for falls and rises. USD/CAD log-change RMSE ×100:

{ow}

Neither weight helps: oil's export share rose after 2016 (to 22–30%) while its effect on the loonie fell, so a slope
that grows with the share forecasts worse in every comparison. Separate slopes for falls and rises do a little
better in most comparisons but, inside EcoSim across fourteen start dates, left the USD/CAD error unchanged (0.051
against 0.052) and worsened 1997–2005, so the model keeps one constant slope. What weakened the oil effect after 2016
is probably the end of new oil-sands investment (pipeline limits, a wide discount on Canadian crude), which the
open data sources available here do not measure.

## References

- Meese, R. and K. Rogoff (1983), "Empirical exchange rate models of the seventies", *Journal of International Economics* 14.
- Rossi, B. (2013), "Exchange rate predictability", *Journal of Economic Literature* 51(4).
- Molodtsova, T. and D. Papell (2009), "Out-of-sample exchange rate predictability with Taylor rule fundamentals", *Journal of International Economics* 77.
- Holston, K., T. Laubach and J. Williams (2017), "Measuring the natural rate of interest: international trends and determinants", *Journal of International Economics* 108; real-time estimates from the Federal Reserve Bank of New York.
- Clements, M. and D. Hendry (1998), *Forecasting Economic Time Series*, Cambridge University Press (intercept corrections).
"""
    open(OUT, 'w').write(md)
    print('wrote', os.path.relpath(OUT))


if __name__ == '__main__':
    main()
