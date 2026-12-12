#!/bin/sh
# Donne le volume de donnees au compte "app" (un volume cree par une version
# precedente appartient a root), puis lance l'appli sans les droits root.
set -e
chown -R app:app /app/data
exec setpriv --reuid=app --regid=app --init-groups "$@"
