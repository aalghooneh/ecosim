// LLM adapter for the harness: Ollama's /api/chat. The browser uses the same interface over WebLLM (js/webllm.js).
//   json({system, user, schema, temperature, maxTokens}) -> parsed object (grammar-constrained by `schema`)
//   text({system, user, temperature, maxTokens, onToken}) -> full string (streamed through onToken)

export function ollamaLLM({ host = 'http://127.0.0.1:11434', model = 'qwen2.5:3b', numCtx = 8192 } = {}) {
  host = host.replace(/\/$/, '');
  const stats = { calls: 0, ms: 0 };
  async function chat(body) {
    const t0 = Date.now();
    const r = await fetch(`${host}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: '30m', ...body }),
    });
    if (!r.ok) throw new Error(`Ollama ${r.status}: ${(await r.text()).slice(0, 200)}`);
    stats.calls++;
    return { r, t0 };
  }
  const messages = (system, user) => [{ role: 'system', content: system }, { role: 'user', content: user }];
  return {
    name: `ollama:${model}`,
    stats,
    async json({ system, user, schema, temperature = 0.2, maxTokens = 1200 }) {
      const { r, t0 } = await chat({ stream: false, format: schema, options: { temperature, num_predict: maxTokens, num_ctx: numCtx }, messages: messages(system, user) });
      const j = await r.json();
      stats.ms += Date.now() - t0;
      try { return JSON.parse(j.message?.content || ''); } catch { throw new Error('The model did not return valid JSON.'); }
    },
    async text({ system, user, temperature = 0.5, maxTokens = 900, onToken }) {
      const { r, t0 } = await chat({ stream: true, options: { temperature, num_predict: maxTokens, num_ctx: 16384 }, messages: messages(system, user) });
      const dec = new TextDecoder(); let buf = '', out = '';
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.error) throw new Error(ev.error);
          const t = ev.message?.content;
          if (t) { out += t; if (onToken) onToken(t); }
        }
      }
      stats.ms += Date.now() - t0;
      return out;
    },
  };
}
