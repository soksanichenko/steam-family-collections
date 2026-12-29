#!/usr/bin/env bash
# Prints release notes: the subjects of feat, fix and perf commits since the last tag.
set -euo pipefail

last_tag=$(git describe --tags --abbrev=0 2> /dev/null || true)

notes=$(git log "${last_tag:+$last_tag..}HEAD" --no-merges --format=%s \
  | { grep -E '^(feat|fix|perf)(\(|:|!)' || true; } \
  | sed -E 's/^[a-z]+(\([^)]*\))?!?: //; s/^(.)/- \U\1/')

echo "${notes:-- Maintenance update}"
