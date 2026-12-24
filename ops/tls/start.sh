#!/bin/sh
set -eu
fail(){ echo 'Invalid or expired TLS profile, authority or client confirmation' >&2; exit 1; }
case "${OCW_TLS_HOST:-}" in ''|*[!a-z0-9.-]*|.*|*..*|*.) fail;; esac
port=${OCW_TLS_PORT:-443}
case "$port" in ''|*[!0-9]*|0*) fail;; esac
[ "$port" -le 65535 ] || fail
OCW_AUTHORITY=$OCW_TLS_HOST
[ "$port" = 443 ] || OCW_AUTHORITY="$OCW_TLS_HOST:$port"
case "${OCW_TLS_PROFILE:-}" in
  pilot)
    until=${OCW_TLS_PILOT_UNTIL:-}
    case "$until" in ''|*[!0-9]*) fail;; esac
    case "${OCW_TLS_EXCEPTION_OWNER:-}" in ''|*[!a-zA-Z0-9_.-]*) fail;; esac
    now=$(date +%s)
    [ "${#until}" = 10 ] && [ "$until" -gt "$now" ] && [ "$until" -le "$((now+7776000))" ] || fail
    OCW_GROUPS='X25519MLKEM768:X25519:prime256v1'
    OCW_PROTOCOLS='TLSv1.2 TLSv1.3'
    ;;
  strict)
    [ "${OCW_TLS_CLIENTS_APPROVED:-}" = yes ] || fail
    OCW_GROUPS='X25519MLKEM768'
    OCW_PROTOCOLS='TLSv1.3'
    ;;
  *) fail;;
esac
export OCW_PROTOCOLS OCW_GROUPS OCW_TLS_HOST OCW_AUTHORITY
envsubst '$OCW_PROTOCOLS $OCW_GROUPS $OCW_TLS_HOST $OCW_AUTHORITY' </opt/ocw/edge.conf.template >/etc/nginx/conf.d/default.conf
nginx -t
echo "TLS profile: $OCW_TLS_PROFILE; tickets and early data disabled"
if [ "$OCW_TLS_PROFILE" = pilot ]; then
  # The exception must expire even if the proxy is never restarted.
  parent=$$
  ( sleep "$((until-now))"; kill -TERM "$parent" ) &
fi
exec nginx -g 'daemon off;'
