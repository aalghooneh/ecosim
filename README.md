---
title: EcoSim
emoji: 🏘️
colorFrom: blue
colorTo: red
sdk: docker
app_port: 7860
pinned: false
---

# EcoSim

A monthly two-town macroeconomic simulator: **Liberty Falls** (the U.S. at 1/1000 scale) and **Maple Ridge** (Canada at 1/1000 scale), Jan 2021 – Jan 2031. 2021–2025 replays calibrated history; 2026 onward is a projection with random shocks.

Type a scenario in plain English ("a war pushes oil to $120 for a year from March 2027", "the US puts a 25% tariff on Canadian steel") and a **free, local LLM** (via [Ollama](https://ollama.com)) turns it into simulation events. At the end of a run the model writes a narrative report. No API keys or paid services are needed.

If no model server is reachable, the app falls back to a built-in rule-based parser and a template report.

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

## Configuration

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
