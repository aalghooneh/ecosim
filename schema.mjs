// Zod schema for scenario plans (shared by the server and scripts/gen-schema.mjs).
import { z } from 'zod';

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
export const Plan = z.object({
  title: z.string(),
  interpretation: z.string().describe('2-4 sentences: how the request was translated into simulation inputs and what the engine will then propagate on its own'),
  events: z.array(Event),
});
