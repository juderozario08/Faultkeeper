#!/usr/bin/env bash
# Set up Issue Insights in the background (start.sh runs this detached, logging to .run/ai-setup.log).
# Starts the Ollama container (Docker downloads the image only if it is missing), then downloads the
# Insights model only if it is missing. With --native it uses an Ollama already running on the machine.
#
#   ./scripts/ai-setup.sh            use the Ollama container
#   ./scripts/ai-setup.sh --native   use the Ollama installed on this machine
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
MODEL="${INSIGHTS_MODEL:-qwen2.5-coder:3b}"
NATIVE=0
[ "${1:-}" = "--native" ] && NATIVE=1

log() { echo "[$(date +%H:%M:%S)] $1"; }
tags() { curl -fs --max-time 3 "http://localhost:11434/api/tags"; }
has_model() { tags | grep -Eq "\"name\": ?\"$MODEL(:latest)?\""; }

if [ "$NATIVE" = 0 ]; then
  log "Starting the Ollama container (the first run downloads the image, about 3 GB)"
  docker compose --profile ai up -d ollama || { log "Could not start the Ollama container"; exit 1; }
fi

for ((i = 0; i < 120; i++)); do tags >/dev/null && break; sleep 1; done
tags >/dev/null || { log "Ollama did not answer on :11434"; exit 1; }

if has_model; then
  log "Model $MODEL is already downloaded"
else
  log "Downloading the model $MODEL (first run only, about 2 GB)"
  if [ "$NATIVE" = 1 ]; then ollama pull "$MODEL"; else docker compose exec -T ollama ollama pull "$MODEL"; fi
  has_model || { log "Model download failed"; exit 1; }
fi
log "Issue Insights is ready"
