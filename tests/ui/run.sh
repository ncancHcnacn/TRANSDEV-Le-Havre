#!/bin/sh
# Tests dans le navigateur (Playwright) contre l'appli lancee (make dev + proxy),
# avec les comptes de demonstration. Usage : make test-ui  [ou : ./run.sh suivi]
# Un seul conteneur pour toute la serie (Playwright installe une fois).
# Hors liste par defaut : comptes-appels (supprime des comptes), code-messagerie
# (pose un code sur 9007), relais-turn (relais TURN lance) : base neuve conseillee.
set -u
cd "$(dirname "$0")"
URL=${URL:-https://localhost:8443}
if ! curl -sk -o /dev/null "$URL/api/health"; then echo "Appli injoignable sur $URL (make dev ?)"; exit 1; fi
TESTS=${*:-messages conversations raccrocher-gourde-alertes parametres-cadrage themes notifs-historique charte tickets souffle suivi gourdes manuel-quiz infirmiere stats engage debordements a11y}
docker run --rm --network host -e URL="$URL" -e TESTS="$TESTS" -v "$PWD":/u mcr.microsoft.com/playwright:v1.55.0-noble sh -c '
  cd /tmp && npm i -s playwright@1.55.0 axe-core@4 >/dev/null 2>&1 && cp /u/*.mjs /tmp/ || exit 1
  fails=0
  for t in $TESTS; do
    out=$(node /tmp/$t.mjs 2>&1); st=$?
    p=$(echo "$out" | grep -c "^PASS"); f=$(echo "$out" | grep -c "^FAIL")
    if [ $st -ne 0 ] || [ "$f" -gt 0 ]; then fails=$((fails + 1)); echo "✗ $t ($p ok, $f échec)"; echo "$out" | grep -E "^FAIL|^   |Error" | head -10
    else echo "✓ $t ($p ok)"; fi
  done
  [ $fails -eq 0 ] && echo "Tout est vert." || { echo "$fails suite(s) en échec."; exit 1; }'
