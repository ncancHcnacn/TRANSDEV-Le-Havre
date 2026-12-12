#!/usr/bin/env python3
"""Ajoute au Manuel les guides video fournis (dossier ressources/).

Les videos sont trop lourdes pour le depot git : ce script les envoie au
serveur (API staff, comme le formulaire d'administration) et publie les
guides. Relancable sans risque : un guide deja present n'est pas duplique.

Usage : python3 scripts/seed_guide_videos.py [URL] [DOSSIER]
  URL     defaut https://localhost:8443 (certificat autosigne accepte)
  DOSSIER defaut ressources/
  Compte staff : variables MATRICULE / MOT_DE_PASSE (defaut 8002 / 1234, comptes de demo).
"""
import json, os, re, ssl, sys, uuid, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
URL = (sys.argv[1] if len(sys.argv) > 1 else "https://localhost:8443").rstrip("/")
DIR = Path(sys.argv[2]) if len(sys.argv) > 2 else HERE.parent / "ressources"
CTX = ssl._create_unverified_context()

VIDEOS = [
    {"id": "v-sabrage", "match": "sabrage", "name": "Sabrage d'aiguille (vidéo)", "icon": "tram",
     "text": "La procédure en cas de sabrage d'aiguille, en vidéo. À regarder à l'arrêt : en situation réelle, arrêtez la rame et appelez le PCC."},
    {"id": "v-mode-degrade", "match": "mode d", "name": "Mode dégradé (vidéo)", "icon": "tram",
     "text": "Tutoriel vidéo sur la conduite en mode dégradé. À regarder à l'arrêt."},
]


def call(method, path, token=None, body=None, ctype="application/json"):
    req = urllib.request.Request(URL + path, method=method, data=body)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    if body is not None:
        req.add_header("Content-Type", ctype)
    with urllib.request.urlopen(req, context=CTX, timeout=600) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def default_guides():
    # Guides embarques du front (static/js/data.js) : objet JS -> JSON.
    src = (HERE / "static/js/data.js").read_text(encoding="utf-8")
    block = re.search(r"export const DEFAULT_GUIDES = (\[.*?\n\]);", src, re.S).group(1)
    block = re.sub(r"\b(id|kind|cat|name|icon|steps|t|img|video|text|quiz|q|a|ok):", r'"\1":', block)
    return json.loads(re.sub(r",(\s*[\]}])", r"\1", block))


def upload(token, path):
    b = "----" + uuid.uuid4().hex
    head = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="video.mp4"\r\n'
            "Content-Type: video/mp4\r\n\r\n").encode()
    body = head + path.read_bytes() + f"\r\n--{b}--\r\n".encode()
    return call("POST", "/api/guides/media", token, body, f"multipart/form-data; boundary={b}")["name"]


def main():
    mat, pw = os.environ.get("MATRICULE", "8002"), os.environ.get("MOT_DE_PASSE", "1234")
    token = call("POST", "/api/auth/login", body=json.dumps({"matricule": mat, "password": pw}).encode())["token"]
    items = call("GET", "/api/guides", token)["items"]
    guides = items if items is not None else default_guides()
    files = sorted(DIR.glob("*.mp4"))
    added = 0
    for v in VIDEOS:
        base = v["name"].replace(" (vidéo)", "").lower()
        # Le manuel texte du meme nom recoit la video : un seul guide, deux versions.
        twin = next((g for g in guides if g["name"].lower() == base), None)
        if any(g["id"] == v["id"] for g in guides) or (twin and twin.get("video")):
            print(f"deja present : {v['name']}")
            continue
        f = next((f for f in files if v["match"] in f.name.lower()), None)
        if not f:
            print(f"video introuvable pour « {v['name']} » dans {DIR}")
            continue
        print(f"envoi de {f.name} ({f.stat().st_size // 1_000_000} Mo)...")
        name = upload(token, f)
        if twin:
            twin.update(video=name, text=twin.get("text") or v["text"])
        else:
            guides.append({"id": v["id"], "kind": "video", "cat": "technique", "name": v["name"], "icon": v["icon"],
                           "steps": [], "video": name, "text": v["text"], "quiz": []})
        added += 1
    if added:
        call("PUT", "/api/guides", token, json.dumps(guides).encode())
    print(f"{added} guide(s) video ajoute(s) ; {len(guides)} guides au total.")


if __name__ == "__main__":
    main()
