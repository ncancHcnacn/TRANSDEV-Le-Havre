#!/usr/bin/env python3
"""Regenere la liste SHELL de static/sw.js (fichiers disponibles hors ligne)
a partir de l'arborescence de static/ : a lancer apres l'ajout, le renommage
ou la suppression d'un fichier JS, CSS, de vue ou d'image (make sw).
Avec --check : echoue si la liste n'est pas a jour (sans rien modifier)."""
import os, re, sys

ROOT = os.path.join(os.path.dirname(__file__), "..", "static")
EXT = (".js", ".css", ".html", ".png", ".jpg", ".svg", ".webmanifest")
SKIP = {"sw.js"}


def files():
    out = []
    for d, _, names in os.walk(ROOT):
        for n in names:
            p = os.path.relpath(os.path.join(d, n), ROOT).replace(os.sep, "/")
            if n.endswith(EXT) and p not in SKIP and not n.startswith("."):
                out.append(p)
    # index.html et le point d'entree d'abord, puis par dossier
    return sorted(out, key=lambda p: (p != "index.html", p != "js/app.js", p.count("/") == 0, p))


def render(lst):
    urls = ['"./"'] + [f'"./{p}"' for p in lst]
    lines = [", ".join(urls[i:i + 6]) for i in range(0, len(urls), 6)]
    return "const SHELL = [\n  " + ",\n  ".join(lines) + "\n];"


path = os.path.join(ROOT, "sw.js")
src = open(path).read()
new = re.sub(r"const SHELL = \[.*?\];", lambda _: render(files()), src, count=1, flags=re.S)
if "--check" in sys.argv:
    if new != src:
        sys.exit("static/sw.js : liste SHELL pas a jour (lancer : make sw)")
    print("sw.js : liste SHELL a jour")
elif new != src:
    open(path, "w").write(new)
    print("sw.js : liste SHELL regeneree")
else:
    print("sw.js : deja a jour")
