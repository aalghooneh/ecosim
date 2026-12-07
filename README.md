# EcoSim

A monthly two-town macroeconomic simulator: **Liberty Falls** (the U.S. at 1/1000 scale) and **Maple Ridge** (Canada at 1/1000 scale), Jan 2021 – Jan 2031. 2021–2025 replays calibrated history; 2026 onward is a projection with random shocks.

**Live:** https://aalghooneh.github.io/ecosim/

Type a scenario in plain English ("a war pushes oil to $120 for a year from March 2027", "the US puts a 25% tariff on Canadian steel") and a **free LLM** turns it into simulation events. At the end of a run it writes a narrative report. No API keys or paid services are needed. The model runs in one of two places:

- **In your browser** (the hosted site): click **Turn on AI** and [WebLLM](https://github.com/mlc-ai/web-llm) runs Qwen2.5‑3B on your GPU through WebGPU. It downloads ~2 GB once, which the browser caches, and needs a recent Chrome, Edge or Safari. Nothing leaves your device.
- **On a server** (`npm start`): the Node server calls a local [Ollama](https://ollama.com) model.

Both run the small model inside a custom **AI harness** (`js/harness.js`): code reads the dates, numbers and countries, the model answers small questions one event at a time, and every plan is checked with a dry run of the simulator. On a held-out test set it raised the score of the same 3B model from 0.69 to 0.98 (`eval/`, see [METHODS §8.7](docs/METHODS.md#87-the-ai-harness)).

Without either, the app falls back to a built-in rule-based parser and a template report.

**How it works:** see [docs/METHODS.md](docs/METHODS.md) for the model equations, calibration, scenario mechanics and how the AI is used in the loop.

**Backtests:** pick **From / model from / to** in the controls (start as early as 1996) to let the model take over in the past and compare it with what actually happened; the charts show the actual data (FRED) as thick faded lines. Tick **events-aware** to give the model the actual world prices, US dollar, fiscal and trade policy, population and critical events (2008 crisis, COVID, pandemic shortages), so you can see whether its economics (rates, inflation, jobs, USD/CAD) behaves right. Example: [`?start=2006&takeover=2007&end=2016&known=1`](https://aalghooneh.github.io/ecosim/?start=2006&takeover=2007&end=2016&known=1). [docs/BACKTEST.md](docs/BACKTEST.md) has the full study of three decades and fourteen five-year runs from 1997 to 2023, focused on USD/CAD (`node eval/backtest.mjs`). [docs/ECONOMETRICS.md](docs/ECONOMETRICS.md) has the statistical checks behind the exchange-rate and bond-yield equations, back to 1976 (`eval/econometrics/econometrics.py`).

## Run locally

```sh
ollama pull qwen2.5:3b      # ~2 GB, one time
npm install
npm start                   # http://127.0.0.1:8731
```

You can also open `index.html` directly in a browser; that runs the simulator with the offline parser only.

## Run with Docker (simulator + model in one container)

```sh
docker build -t ecosim .
docker run -p 7860:7860 ecosim   # http://localhost:7860
```

## Deployment

`.github/workflows/deploy.yml` runs on every push and pull request to `main`. It syntax-checks the code, checks that `js/plan-schema.json` matches `schema.mjs`, and runs a full headless simulation. On pushes to `main` it then publishes the static site (`index.html`, `css/`, `js/`) to GitHub Pages.

If you change the scenario schema in `schema.mjs`, regenerate the browser copy with `node scripts/gen-schema.mjs`.

## Configuration (server mode)

| Variable | Default | Meaning |
|---|---|---|
| `OLLAMA_MODEL` | `qwen2.5:3b` | Any Ollama model; larger models (e.g. `qwen3:8b`) give better scenarios and reports |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Ollama server URL |
| `HOST` / `PORT` | `127.0.0.1` / `8731` | Where the web server listens |

## Headless runs

```sh
node scripts/headless.js 2021        # annual summary for a seed
node scripts/scenario-test.js '[...]' # compare a scenario against the baseline
```
