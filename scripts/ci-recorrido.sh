#!/usr/bin/env bash
# Corre un recorrido en GitHub Actions. Cada uno crea sus cuentas desde la misma
# dirección y la app tiene dos topes de altas: tres cada 10 s (en memoria) y diez
# cada 10 min (en la base). Se espera el primero y se vacía el segundo, solo en
# la base desechable, para que un recorrido no deje sin cuentas al siguiente.
set -euo pipefail
case "$DATABASE_URL" in
  *@localhost:*|*@127.0.0.1:*) ;;
  *) echo "ci-recorrido solo corre contra una base local" >&2; exit 1 ;;
esac
psql -q "$DATABASE_URL" -c "delete from rate_limit_bucket"
sleep 11
exec node "$1"
