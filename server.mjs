// EcoSim server: serves the static app and turns natural-language scenarios into
// structured simulation events using a free local model served by Ollama (structured outputs).
//   ollama pull qwen2.5:3b && node server.mjs      → http://127.0.0.1:8731
// Env: OLLAMA_HOST (default http://127.0.0.1:11434), OLLAMA_MODEL (default qwen2.5:3b), HOST, PORT.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { Plan } from './schema.mjs';

const { SYSTEM, REPORT_SYSTEM, finishPlan } = createRequire(import.meta.url)('./js/llm-prompts.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8731);
const HOST = process.env.HOST || '127.0.0.1';
const OLLAMA = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');
const MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';



const PLAN_SCHEMA = z.toJSONSchema(Plan);

async function ollamaChat(body) {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, keep_alive: '30m', ...body }),
  });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

async function interpret(prompt, context) {
  const r = await ollamaChat({
    stream: false,
    format: PLAN_SCHEMA,
    options: { temperature: 0.2, num_ctx: 8192 },
    messages: [
      { role: 'system', content: SYSTEM + '\nReply with JSON only, matching the schema.' },
      { role: 'user', content: `Simulation context:\n${JSON.stringify(context)}\n\nScenario request:\n${prompt}` },
    ],
  });
  const j = await r.json();
  let raw;
  try { raw = JSON.parse(j.message?.content || ''); } catch { throw new Error('The model did not return valid JSON.'); }
  const parsed = Plan.safeParse(raw);
  if (!parsed.success) throw new Error('Could not parse a scenario from the model response.');
  return finishPlan(parsed.data);
}



async function streamReport(facts, res) {
  const r = await ollamaChat({
    stream: true,
    options: { temperature: 0.5, num_ctx: 16384 },
    messages: [
      { role: 'system', content: REPORT_SYSTEM },
      { role: 'user', content: `Facts of this run:\n${JSON.stringify(facts)}` },
    ],
  });
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line) continue;
      const ev = JSON.parse(line);
      if (ev.error) throw new Error(ev.error);
      if (ev.message?.content) res.write(ev.message.content);
    }
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(here, rel));
  if (!file.startsWith(here + path.sep) || file.includes(`${path.sep}node_modules${path.sep}`) || !TYPES[path.extname(file)]) {
    res.writeHead(404); return res.end('Not found');
  }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, model: MODEL }));
  }
  if (req.method === 'POST' && req.url === '/api/interpret') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 200000) req.destroy(); });
    req.on('end', async () => {
      try {
        const { prompt, context } = JSON.parse(body || '{}');
        if (!prompt || typeof prompt !== 'string') throw new Error('Missing prompt');
        const t0 = Date.now();
        const plan = await interpret(prompt.slice(0, 2000), context || {});
        console.log(`[interpret] ${Date.now() - t0}ms · "${prompt.slice(0, 80)}" → ${plan.events.length} events`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ plan, source: MODEL }));
      } catch (e) {
        console.error('[interpret] error:', e.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  if (req.method === 'POST' && req.url === '/api/report') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 600000) req.destroy(); });
    req.on('end', async () => {
      let started = false;
      try {
        const { facts } = JSON.parse(body || '{}');
        if (!facts || typeof facts !== 'object') throw new Error('Missing facts');
        const t0 = Date.now();
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        started = true;
        await streamReport(facts, res);
        console.log(`[report] ${Date.now() - t0}ms`);
        res.end();
      } catch (e) {
        console.error('[report] error:', e.message);
        if (!started) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
        else { res.end(`\n\n_(Report interrupted: ${e.message})_`); }
      }
    });
    return;
  }
  if (req.method === 'GET') return serveStatic(req, res);
  res.writeHead(405); res.end();
});

server.listen(PORT, HOST, () => console.log(`EcoSim running at http://${HOST}:${PORT} · model ${MODEL} via ${OLLAMA}`));
