#!/usr/bin/env bash
# Construit un .zip prêt pour l'AMO (addons.mozilla.org) avec manifest.json
# À LA RACINE du ZIP, sans .git/, sans __MACOSX/, sans ._* (resource forks macOS).
#
# Usage : ./build.sh        → dist/idem-stats-extention.zip
set -euo pipefail

NAME="idem-stats-extention"
OUT_DIR="dist"
OUT_FILE="$OUT_DIR/$NAME.zip"

mkdir -p "$OUT_DIR"
rm -f "$OUT_FILE"

# Nettoie d'abord les ._* éventuels que macOS a pu déposer
find . -name '._*' -type f -delete 2>/dev/null || true
find . -name '.DS_Store' -type f -delete 2>/dev/null || true

# Génère les icônes si absentes (PNG 16/48/128 fabriquées depuis le logo du design)
if [ ! -f icons/icon16.png ] || [ ! -f icons/icon48.png ] || [ ! -f icons/icon128.png ]; then
  echo "→ Génération des icônes (icons/generate.py)…"
  python3 icons/generate.py
fi

# Important : on zippe le CONTENU du dossier (manifest.json à la racine du zip),
# pas le dossier lui-même. AMO refuse les zips où manifest.json est imbriqué.
#  -r           : récursif
#  -X           : sans attributs étendus macOS (resource forks)
#  --exclude    : on jarte le bruit
zip -r -X "$OUT_FILE" . \
  --exclude '*.DS_Store' \
  --exclude '__MACOSX/*' \
  --exclude '*/__MACOSX/*' \
  --exclude '._*' \
  --exclude '*/._*' \
  --exclude '.git/*' \
  --exclude '.gitignore' \
  --exclude '.vscode/*' \
  --exclude '.idea/*' \
  --exclude 'dist/*' \
  --exclude 'build.sh' \
  --exclude '*.zip' \
  --exclude '*.crx' \
  --exclude 'README.md' \
  --exclude 'icons/generate.py' \
  --exclude 'icons/README.txt'

echo
echo "✓ Package : $OUT_FILE"
echo "  Contenu :"
unzip -l "$OUT_FILE" | sed -n '1,20p'
echo
echo "  Vérif manifest.json à la racine :"
unzip -l "$OUT_FILE" | grep -q '^.\+ manifest\.json$' \
  && echo "  ✓ OK" \
  || { echo "  ✗ ÉCHEC — manifest.json absent ou imbriqué"; exit 1; }
