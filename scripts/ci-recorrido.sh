#!/usr/bin/env bash
# Corre un recorrido en GitHub Actions. La app admite tres altas de cuenta cada
# 10 s desde la misma dirección y cada recorrido crea las suyas: se espera esa
# ventana para que uno no deje sin cuentas al siguiente.
set -euo pipefail
sleep 11
exec node "$1"
