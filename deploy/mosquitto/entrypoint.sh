#!/bin/sh
# Starts Mosquitto with Caddy's certificate for $APP_DOMAIN, and restarts it
# when Caddy renews the certificate (checked every hour; the Pis reconnect by
# themselves and keep their data meanwhile).
# `docker compose kill -s HUP mqtt` reloads the passwd and acl files.
set -eu

SRC=/caddy-data/caddy/certificates
DST=/mosquitto/certs

find_cert() { find "$SRC" -type f -name "${APP_DOMAIN}.crt" 2>/dev/null | head -n 1; }

copy_cert() {
  crt=$(find_cert)
  [ -n "$crt" ] || return 1
  mkdir -p "$DST"
  cp "$crt" "$DST/cert.pem"
  cp "${crt%.crt}.key" "$DST/key.pem"
  chown mosquitto:mosquitto "$DST/cert.pem" "$DST/key.pem"
  chmod 600 "$DST/key.pem"
}

fingerprint() { md5sum "$(find_cert)" | cut -d ' ' -f 1; }

echo "Waiting for Caddy's certificate for ${APP_DOMAIN}…"
until copy_cert; do sleep 10; done
last=$(fingerprint)

pid=
start() {
  mosquitto -c /mosquitto/config/mosquitto.conf &
  pid=$!
}
trap 'kill -TERM "$pid" 2>/dev/null; wait "$pid"; exit 0' TERM INT
trap 'kill -HUP "$pid" 2>/dev/null' HUP

start
while :; do
  sleep 3600 &
  wait $! || true
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "Mosquitto stopped; exiting so Docker restarts the container."
    exit 1
  fi
  now=$(fingerprint)
  if [ "$now" != "$last" ]; then
    echo "Certificate renewed; restarting Mosquitto."
    copy_cert
    kill -TERM "$pid"
    wait "$pid" || true
    start
    last=$now
  fi
done
