#!/bin/sh
# Start Ollama in the background, wait for it, then run the EcoSim server.
OLLAMA_HOST=127.0.0.1:11434 ollama serve &
until curl -sf http://127.0.0.1:11434/api/version >/dev/null; do sleep 1; done
exec node server.mjs
