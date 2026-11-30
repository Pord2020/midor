#!/bin/sh
set -e

case "${MIDOR_BIND_ADDRESS:-127.0.0.1}" in
  127.0.0.1|localhost|::1) ;;
  *)
    echo "ERROR: Midor Docker solo permite bind loopback. Publica HTTPS desde un proxy frontal del host hacia 127.0.0.1:3000." >&2
    exit 1
    ;;
esac

if [ -z "${MIDOR_USERNAME:-}" ] || [ -z "${MIDOR_PASSWORD:-}" ]; then
  echo "ERROR: Docker requiere MIDOR_USERNAME y MIDOR_PASSWORD" >&2
  exit 1
fi
# Run any pending migrations against the SQLite database
node_modules/.bin/prisma migrate deploy
# The Docker port is published only on host loopback. Next listens on the
# container interface so Docker's local-only mapping can reach it.
exec node_modules/.bin/next start -H 0.0.0.0
