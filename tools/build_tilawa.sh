#!/bin/sh
# Rebuilds vendor/tilawa.js: the Tilawa listening engine (@tilawa/core, MIT) bundled with
# onnxruntime-web (MIT) into one file the app loads the first time someone taps Listen.
# The app itself has no build step; run this only to move to a newer Tilawa.
#
# onnxruntime-web's version must be one that tilawa.dev hosts the WebAssembly files for
# (listed in its manifest.json). The app loads the models, the reference and the WebAssembly files from
# engine/, not from tilawa.dev, so a newer Tilawa also needs its own files put there (see README.md).
set -e
TILAWA=2.5.1
ORT=1.30.0
ESBUILD=0.25.12

cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(
  cd "$work"
  npm init -y >/dev/null
  npm install --silent --no-audit --no-fund "@tilawa/core@$TILAWA" "onnxruntime-web@$ORT" "esbuild@$ESBUILD"
  echo 'export { createTilawa } from "@tilawa/core/web";' > entry.mjs
  ./node_modules/.bin/esbuild entry.mjs --bundle --format=esm --minify --target=es2020 --legal-comments=none --outfile=tilawa.js
)
mkdir -p vendor
{
  echo "/* Tilawa $TILAWA (MIT, tilawa.dev) bundled with onnxruntime-web $ORT (MIT). Built by tools/build_tilawa.sh; licences in vendor/LICENSES.md. */"
  cat "$work/tilawa.js"
} > vendor/tilawa.js
{
  echo "# Licences for vendor/tilawa.js"
  echo
  echo "## Tilawa (@tilawa/core $TILAWA)"
  echo
  cat "$work/node_modules/@tilawa/core/LICENSE"
  echo
  cat "$work/node_modules/@tilawa/core/NOTICE.md"
  echo
  echo "## onnxruntime-web $ORT"
  echo
  cat "$work/node_modules/onnxruntime-web/LICENSE" 2>/dev/null || echo "MIT License. Copyright (c) Microsoft Corporation. https://github.com/microsoft/onnxruntime/blob/main/LICENSE"
} > vendor/LICENSES.md
ls -l vendor
