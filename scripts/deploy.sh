#!/usr/bin/env bash
# Build and publish dist/ to the gh-pages branch.
set -euo pipefail
cd "$(dirname "$0")/.."

GH_PAGES=1 npm run build
cd dist
git init -q -b gh-pages
git add -A
git commit -q -m "deploy $(date -u +%Y-%m-%dT%H:%M:%SZ)"
git push -f https://github.com/dested/fabletest-mapviewer.git gh-pages
cd ..
rm -rf dist/.git
echo "deployed → https://dested.github.io/fabletest-mapviewer/"
