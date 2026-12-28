#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(git -C "$script_dir" rev-parse --show-toplevel)"
cd "$repo_root"

msg="${1:-Update Python Field Guide ($(date '+%Y-%m-%d %H:%M'))}"

# 1. Validate JS syntax and module schemas
echo "Validating handbook JavaScript..."
node --check app.js
for f in data/module*.js; do
  node --check "$f"
done

# 2. Check if there are changes to commit
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Staging changes..."
  git add -A
  echo "Committing: $msg"
  PYGUIDE_NO_PUSH=1 git commit -m "$msg"
else
  echo "No uncommitted changes."
fi

# 3. Push to GitHub (triggers GitHub Pages workflow automatically)
echo "Pushing to origin/main..."
git push origin main
echo "Done! GitHub Pages will rebuild at: https://anjeetk.github.io/Python/"
