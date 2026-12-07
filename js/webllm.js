/* In-browser LLM (WebLLM on WebGPU): used when no EcoSim server is reachable, e.g. on GitHub Pages.
 * The model is downloaded once (cached by the browser) only after the user opts in. It runs inside the same
 * AI harness as the server (js/harness.js), through the adapter below. */
(function (global) {
  const WEBLLM_URL = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.87/+esm';
  const MODEL = 'Qwen2.5-3B-Instruct-q4f16_1-MLC';
  const KEY = 'ecosim.webllm';

  let enginePromise = null, onProgress = null, ready = false, harness = null;

  const supported = () => typeof navigator !== 'undefined' && !!navigator.gpu;
  function enabled() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }
  function setEnabled(on) { try { on ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* storage blocked */ } }

  function load(progress) {
    if (progress) onProgress = progress;
    if (!enginePromise) {
      enginePromise = (async () => {
        if (!supported()) throw new Error('this browser has no WebGPU');
        const webllm = await import(WEBLLM_URL);
        const engine = await webllm.CreateMLCEngine(MODEL,
          { initProgressCallback: (r) => onProgress && onProgress(r) },
          { context_window_size: 16384 });
        ready = true;
        return engine;
      })();
      enginePromise.catch(() => { enginePromise = null; });
    }
    return enginePromise;
  }

  // the harness's LLM interface over WebLLM
  const llm = {
    name: 'webllm:' + MODEL,
    stats: { calls: 0, ms: 0 },
    async json({ system, user, schema, temperature = 0.2, maxTokens = 1200 }) {
      const engine = await load();
      const t0 = Date.now();
      const reply = await engine.chat.completions.create({
        temperature, max_tokens: maxTokens,
        response_format: { type: 'json_object', schema: JSON.stringify(schema) },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      });
      this.stats.calls++; this.stats.ms += Date.now() - t0;
      try { return JSON.parse(reply.choices[0].message.content || ''); } catch { throw new Error('the model did not return valid JSON'); }
    },
    async text({ system, user, temperature = 0.5, maxTokens = 900, onToken }) {
      const engine = await load();
      const t0 = Date.now();
      const stream = await engine.chat.completions.create({
        stream: true, temperature, max_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      });
      let out = '';
      for await (const chunk of stream) {
        const t = chunk.choices[0]?.delta?.content;
        if (t) { out += t; if (onToken) onToken(t); }
      }
      this.stats.calls++; this.stats.ms += Date.now() - t0;
      return out;
    },
  };

  function getHarness() {
    if (!harness) harness = global.EcoHarness.createHarness({ llm, Sim: global.EcoEngine.Sim, D: global.EcoEngine.D, prompts: global.EcoLLMPrompts, examples: global.EcoHarnessExamples, setPeriod: global.EcoEngine.setPeriod });
    return harness;
  }

  async function interpret(prompt, context, progress) {
    await load(progress);
    const { plan } = await getHarness().interpret(String(prompt).slice(0, 2000), context);
    if (!plan || !Array.isArray(plan.events)) throw new Error('could not parse a scenario from the model response');
    return global.EcoLLMPrompts.finishPlan(plan);
  }

  async function report(facts, onText, progress) {
    await load(progress);
    await getHarness().report(facts, onText);
  }

  global.EcoWebLLM = { MODEL, supported, enabled, setEnabled, load, interpret, report, isReady: () => ready };
})(window);
