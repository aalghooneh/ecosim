/* In-browser LLM (WebLLM on WebGPU): used when no EcoSim server is reachable, e.g. on GitHub Pages.
 * The model is downloaded once (cached by the browser) only after the user opts in. */
(function (global) {
  const WEBLLM_URL = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.87/+esm';
  const MODEL = 'Qwen2.5-3B-Instruct-q4f16_1-MLC';
  const KEY = 'ecosim.webllm';
  const P = () => global.EcoLLMPrompts;

  let enginePromise = null, schemaPromise = null, onProgress = null, ready = false;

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

  function schema() {
    if (!schemaPromise) {
      schemaPromise = fetch('js/plan-schema.json').then((r) => { if (!r.ok) throw new Error('schema ' + r.status); return r.text(); });
      schemaPromise.catch(() => { schemaPromise = null; });
    }
    return schemaPromise;
  }

  async function interpret(prompt, context, progress) {
    const [engine, sch] = await Promise.all([load(progress), schema()]);
    const reply = await engine.chat.completions.create({
      temperature: 0.2,
      max_tokens: 3000,
      response_format: { type: 'json_object', schema: sch },
      messages: [
        { role: 'system', content: P().SYSTEM + '\nReply with JSON only, matching the schema.' },
        { role: 'user', content: `Simulation context:\n${JSON.stringify(context)}\n\nScenario request:\n${prompt.slice(0, 2000)}` },
      ],
    });
    let plan;
    try { plan = JSON.parse(reply.choices[0].message.content || ''); } catch { throw new Error('the model did not return valid JSON'); }
    if (!plan || !Array.isArray(plan.events)) throw new Error('could not parse a scenario from the model response');
    return P().finishPlan(plan);
  }

  async function report(facts, onText, progress) {
    const engine = await load(progress);
    const stream = await engine.chat.completions.create({
      stream: true,
      temperature: 0.5,
      max_tokens: 1500,
      messages: [
        { role: 'system', content: P().REPORT_SYSTEM },
        { role: 'user', content: `Facts of this run:\n${JSON.stringify(facts)}` },
      ],
    });
    for await (const chunk of stream) {
      const t = chunk.choices[0]?.delta?.content;
      if (t) onText(t);
    }
  }

  global.EcoWebLLM = { MODEL, supported, enabled, setEnabled, load, interpret, report, isReady: () => ready };
})(window);
