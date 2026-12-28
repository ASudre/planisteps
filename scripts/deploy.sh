#!/usr/bin/env bash
# Builds the app and publishes it on GitHub Pages (branch gh-pages).
# The Google client ID comes from .env.local; it is public by design.
set -euo pipefail
cd "$(dirname "$0")/.."
grep -q '^VITE_GOOGLE_CLIENT_ID=.*[0-9].*\.apps\.googleusercontent\.com' .env.local || { echo "Set your client ID in .env.local first."; exit 1; }
npm test
npm run build
remote=$(git remote get-url origin)
name=$(git config user.name)
email=$(git config user.email)
site=$(mktemp -d)
trap 'rm -rf "$site"' EXIT
cp -r dist/. "$site"
touch "$site/.nojekyll"
git -C "$site" init -q -b gh-pages
git -C "$site" add -A
git -C "$site" -c user.name="$name" -c user.email="$email" commit -q -m "Deploy $(git rev-parse --short HEAD)"
git -C "$site" push -q --force "$remote" gh-pages
echo "Published. The site updates within a minute or two."
