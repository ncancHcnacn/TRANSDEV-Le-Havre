#!/bin/sh
# Lancement du relais STUN/TURN (coturn) des appels video. Parametres : .env
# (TURN_SECRET obligatoire ; TURN_REALM, TURN_EXTERNAL_IP, TURN_MIN_PORT,
# TURN_MAX_PORT, TURN_ALLOW_LAN facultatifs).
set -eu
if [ "${#TURN_SECRET}" -lt 16 ]; then
  echo "TURN_SECRET manquant ou trop court (16 caracteres min., ex. : openssl rand -hex 32)"
  exit 1
fi
set -- --listening-port=3478 --fingerprint --use-auth-secret \
  --static-auth-secret="$TURN_SECRET" --realm="$TURN_REALM" \
  --min-port="$TURN_MIN_PORT" --max-port="$TURN_MAX_PORT" \
  --no-cli --no-tls --no-dtls --no-multicast-peers \
  --user-quota=4 --total-quota=200 --log-file=stdout --simple-log \
  --denied-peer-ip=0.0.0.0-0.255.255.255 \
  --denied-peer-ip=169.254.0.0-169.254.255.255
# Par defaut le relais refuse de joindre les reseaux prives : un compte de
# l'appli ne peut pas s'en servir pour atteindre le reseau interne.
# TURN_ALLOW_LAN=1 seulement pour un essai sur un reseau local.
if [ "$TURN_ALLOW_LAN" != "1" ]; then
  set -- "$@" \
    --denied-peer-ip=10.0.0.0-10.255.255.255 \
    --denied-peer-ip=172.16.0.0-172.31.255.255 \
    --denied-peer-ip=192.168.0.0-192.168.255.255 \
    --denied-peer-ip=100.64.0.0-100.127.255.255 \
    --denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff \
    --denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
fi
# Serveur derriere un NAT (machine virtuelle cloud) : "IP publique" ou
# "IP publique/IP privee".
if [ -n "$TURN_EXTERNAL_IP" ]; then
  set -- "$@" --external-ip="$TURN_EXTERNAL_IP"
fi
exec turnserver "$@"
