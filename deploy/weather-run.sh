#!/bin/bash
# Roda a ingestão de vento real (ADR-0011) a partir da release atual do ambiente.
# Uso: weather-run.sh <ambiente>   (prod|test — instanciado pela unit sail-weather@)
# Release sem o script (antiga ou legada): sai 0 sem fazer nada, para o timer não falhar
# durante a transição.
set -euo pipefail
APP=$(readlink -f "/opt/sail/${1:?uso: weather-run.sh <ambiente>}/current")
if [ ! -f "$APP/server/weather-ingest.mjs" ]; then
  echo "release sem ingestão de vento ($APP); nada a fazer"
  exit 0
fi
exec /opt/node/bin/node "$APP/server/weather-ingest.mjs"
