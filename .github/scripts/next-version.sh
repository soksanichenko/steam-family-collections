#!/usr/bin/env bash
# Prints the version to release: the one in millennium.toml if it has no tag yet,
# otherwise the next patch version without a tag.
set -euo pipefail

version=$(sed -nE 's/^version = "([0-9]+\.[0-9]+\.[0-9]+)"$/\1/p' millennium.toml)
[ -n "$version" ] || { echo 'No version in millennium.toml' >&2; exit 1; }

while git rev-parse -q --verify "refs/tags/v$version" > /dev/null; do
  version="${version%.*}.$((${version##*.} + 1))"
done
echo "$version"
