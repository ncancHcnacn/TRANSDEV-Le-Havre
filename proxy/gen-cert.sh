#!/bin/sh
# Certificat HTTPS autosigne couvrant localhost + TOUTES les IP actuelles du PC
# (le proxy tourne sur le reseau de l'hote : il les voit directement), plus
# CERT_HOSTS si renseigne. Un certificat fourni (cert.pem + key.pem sans
# marqueur .hosts, ex. Let's Encrypt) n'est jamais touche.
# Usage : gen-cert.sh        -> genere si besoin
#         gen-cert.sh watch  -> surveille les IP et regenere + recharge nginx
D=/etc/nginx/certs
mkdir -p "$D"

hosts() {
  { ip -4 -o addr show 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | grep -v '^127\.'
    echo "${CERT_HOSTS:-}" | tr ',' '\n'; } | grep -v '^$' | sort -u | paste -sd, -
}

gen() {
  [ -s "$D/cert.pem" ] && [ ! -f "$D/.hosts" ] && return 1
  H=$(hosts)
  [ -s "$D/cert.pem" ] && [ "$(cat "$D/.hosts" 2>/dev/null)" = "$H" ] && return 1
  SAN="DNS:localhost,IP:127.0.0.1"
  for h in $(echo "$H" | tr ',' ' '); do
    case "$h" in *[!0-9.]*) SAN="$SAN,DNS:$h" ;; *) SAN="$SAN,IP:$h" ;; esac
  done
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj "/CN=Mon Espace" \
    -addext "subjectAltName=$SAN" -keyout "$D/key.pem" -out "$D/cert.pem" 2>/dev/null
  echo "$H" > "$D/.hosts"
  echo "Certificat pour : $SAN"
  for ip in $(echo "$H" | tr ',' ' '); do echo "  -> https://$ip:${HTTPS_PORT:-8443}"; done
  return 0
}

if [ "$1" = "watch" ]; then
  while sleep 20; do gen && nginx -s reload; done
else
  gen || true
  # Surveillance en arriere-plan : l'IP du Wi-Fi change souvent (DHCP).
  nohup /usr/local/bin/gen-cert.sh watch >/proc/1/fd/1 2>&1 &
fi
