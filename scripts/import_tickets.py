#!/usr/bin/env python3
"""Importe un export CSV Mobirecord dans l'appli (comme l'ecran Administration).

A lancer a chaque nouvel export (ou en tache planifiee) : nouveaux tickets et
mises a jour sont detectes, les agents concernes sont notifies.

Usage : python3 scripts/import_tickets.py FICHIER.csv [URL]
  URL defaut https://localhost:8443 ; compte staff : MATRICULE / MOT_DE_PASSE
  (defaut 8002 / 1234).
"""
import json, os, ssl, sys, urllib.request

if len(sys.argv) < 2:
    sys.exit(__doc__)
URL = (sys.argv[2] if len(sys.argv) > 2 else "https://localhost:8443").rstrip("/")
CTX = ssl._create_unverified_context()


def call(path, body, ctype, token=None):
    req = urllib.request.Request(URL + path, method="POST", data=body)
    req.add_header("Content-Type", ctype)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    with urllib.request.urlopen(req, context=CTX, timeout=120) as r:
        return json.loads(r.read())


mat, pw = os.environ.get("MATRICULE", "8002"), os.environ.get("MOT_DE_PASSE", "1234")
token = call("/api/auth/login", json.dumps({"matricule": mat, "password": pw}).encode(), "application/json")["token"]
raw = open(sys.argv[1], "rb").read()
try:
    text = raw.decode("utf-8")
except UnicodeDecodeError:
    text = raw.decode("cp1252")  # exports Excel/Windows
r = call("/api/tickets/import", text.encode("utf-8"), "text/csv; charset=utf-8", token)
print(f"{r['total']} lus : {r['new']} nouveaux, {r['updated']} mis a jour, {r['unchanged']} inchanges.")
