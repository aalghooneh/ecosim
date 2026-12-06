// Run the engine without a browser and print the annual summary.
const { Sim } = require('../js/engine.js');
const seed = Number(process.argv[2] || 2021);
const s = new Sim(seed);
while (!s.done) s.stepMonth();
const f = (v, d = 1) => v.toFixed(d).padStart(6);
console.log('year | US gdp$B real nom infl  u  pol  rev%  bal  debt  eq     | CA gdpC$B real nom infl  u  pol  rev%  bal  debt eq      | wti fx');
for (const r of s.annual) {
  const a = r.US, b = r.CA;
  console.log(r.year, '|', f(a.gdp/1e9,2), f(a.realG), f(a.nomG), f(a.infl), f(a.u), f(a.policy,2), f(a.rev/a.gdp*100), f(a.bal), f(a.debt,0), f(a.eq,0),
    '|', f(b.gdp/1e9,2), f(b.realG), f(b.nomG), f(b.infl), f(b.u), f(b.policy,2), f(b.rev/b.gdp*100), f(b.bal), f(b.debt,0), f(b.eq,0), '|', f(r.wti,0), f(r.fx,3));
}
for (const c of ['US','CA']) {
  const T = s.T[c];
  console.log(c, 'pop', T.pop.toFixed(0), 'gdpPc', (T.N/T.pop).toFixed(0), 'nwPc', (T.netWorth/T.pop).toFixed(0), 'wage', T.avgWage.toFixed(0), 'C/N', (T.C/T.N).toFixed(3), 'home', T.hist.home.at(-1).toFixed(0));
  console.log('  flows', Object.entries(T.flows).map(([k,v])=>k+':'+(v/1e6).toFixed(0)).join(' '));
  console.log('  sectors', T.sectors.map(x=>x.key+':'+(x.nominal/T.N*100).toFixed(1)).join(' '));
}
console.log('events:', s.events.filter(e=>e.proj).map(e=>e.label+' '+e.text.slice(0,60)).join('\n  '));
console.log('companies:', s.companies.map(c=>c.tk+':'+c.price.toFixed(0)).join(' '));
