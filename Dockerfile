# EcoSim + a free local LLM (Ollama) in one container.
# Works on Hugging Face Spaces (Docker SDK, free CPU tier) or any Docker host.
FROM ollama/ollama:0.9.0

RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
 && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*

ARG OLLAMA_MODEL=qwen2.5:3b
ENV OLLAMA_MODEL=${OLLAMA_MODEL} \
    OLLAMA_MODELS=/models \
    OLLAMA_HOST=http://127.0.0.1:11434 \
    HOST=0.0.0.0 \
    PORT=7860 \
    HOME=/tmp

# Bake the model into the image so the container starts without a download.
RUN (ollama serve >/dev/null 2>&1 &) && sleep 5 && ollama pull ${OLLAMA_MODEL} && chmod -R a+rX /models

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
RUN chmod +x start.sh

EXPOSE 7860
ENTRYPOINT ["/app/start.sh"]
