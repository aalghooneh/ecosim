// Regenerate js/plan-schema.json (the JSON Schema the in-browser model is constrained to)
// from the Zod schema in schema.mjs:  node scripts/gen-schema.mjs
import fs from 'node:fs';
import { z } from 'zod';
import { Plan } from '../schema.mjs';

const out = new URL('../js/plan-schema.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify(z.toJSONSchema(Plan), null, 1) + '\n');
console.log('wrote', out.pathname);
