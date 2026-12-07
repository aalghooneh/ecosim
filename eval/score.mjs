// Score an interpreted plan against a test case (see eval/interpret-cases.json for the spec format).

const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

function ok(actual, spec) {
  if (spec && typeof spec === 'object' && !Array.isArray(spec)) {
    if ('oneOf' in spec) return spec.oneOf.some((s) => ok(actual, s));
    if ('includes' in spec) return Array.isArray(actual) && spec.includes.every((x) => actual.includes(x));
    if ('min' in spec || 'max' in spec) {
      const v = Number(actual);
      return Number.isFinite(v) && v >= (spec.min ?? -Infinity) - 1e-9 && v <= (spec.max ?? Infinity) + 1e-9;
    }
  }
  if (typeof spec === 'number') return Math.abs(Number(actual) - spec) < 1e-6;
  if (typeof spec === 'string') return String(actual ?? '').toLowerCase() === spec.toLowerCase();
  return actual === spec;
}

// Does a produced event have this identity? `sector` matches the event's sector or any tariff sector.
function matches(ev, m) {
  for (const [k, v] of Object.entries(m)) {
    if (k === 'sector') {
      const secs = [ev.sector, ...(ev.tariff_sectors || [])];
      if (!secs.includes(v)) return false;
    } else if (!ok(ev[k], v)) return false;
  }
  return true;
}

function checkSet(ev, checks) {
  const res = {};
  for (const [k, spec] of Object.entries(checks || {})) res[k] = ok(get(ev, k), spec);
  return res;
}

export function scoreCase(c, plan) {
  const events = (plan && plan.events) || [];
  const used = new Set();
  let earned = 0, possible = 0;
  const detail = [];
  for (const exp of c.expect) {
    const nChecks = Object.keys(exp.checks || {}).length + (exp.anyOf ? Object.keys(exp.anyOf[0]).length : 0);
    possible += 1 + nChecks;
    // best-scoring unused event with the right identity
    let best = null;
    events.forEach((ev, i) => {
      if (used.has(i) || !matches(ev, exp.match)) return;
      const base = checkSet(ev, exp.checks);
      let alt = {};
      if (exp.anyOf) {
        alt = exp.anyOf.map((a) => checkSet(ev, a)).sort((x, y) => Object.values(y).filter(Boolean).length - Object.values(x).filter(Boolean).length)[0];
      }
      const all = { ...base, ...alt };
      const pts = 1 + Object.values(all).filter(Boolean).length;
      if (!best || pts > best.pts) best = { i, pts, all };
    });
    if (best) { used.add(best.i); earned += best.pts; detail.push({ match: exp.match, found: true, checks: best.all }); }
    else detail.push({ match: exp.match, found: false });
  }
  for (const mc of c.minCount || []) {
    possible += 1;
    const n = events.filter((e) => e.kind === mc.kind).length;
    const pass = n >= mc.n; if (pass) earned += 1;
    detail.push({ minCount: mc, n, pass });
  }
  // unexpected extra events cost 0.25 each
  const extras = events.filter((ev, i) => !used.has(i) && !(c.allow || []).some((a) => matches(ev, a)));
  const penalty = 0.25 * extras.length;
  const score = Math.max(0, earned / possible - penalty);
  return { score, perfect: earned === possible && !extras.length, earned, possible, extras: extras.map((e) => `${e.kind}:${e.variable !== 'none' ? e.variable : e.sector}`), detail };
}
