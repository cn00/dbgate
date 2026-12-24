#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if (( $# > 1 )); then
  printf 'Usage: %s [image:tag]\n' "$0" >&2
  exit 1
fi

image=${1:-cn00/dbgate:local}

for command in node yarn docker; do
  if ! command -v "$command" >/dev/null 2>&1; then
    printf 'Required command not found: %s\n' "$command" >&2
    exit 1
  fi
done

node -e "if (Number(process.versions.node.split('.')[0]) !== 24) { console.error('Node.js 24.x is required'); process.exit(1); }"
if [[ $(yarn --version) != 1.* ]]; then
  printf 'Yarn Classic 1.x is required\n' >&2
  exit 1
fi
docker info >/dev/null

printf 'Building %s locally. Preparation modifies package manifests and generated files.\n' "$image"
node adjustPackageJson --premium
yarn install
yarn setCurrentVersion
yarn run prepare:docker
docker build --tag "$image" ./docker

printf 'Built local image: %s\n' "$image"