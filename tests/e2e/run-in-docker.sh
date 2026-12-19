#!/usr/bin/env bash
# Runs the e2e tests in a Linux container, as CI does: headless, on the pinned Obsidian, and
# without opening a window on your screen. Extra arguments go to `playwright test`.
#
# The container works on a copy of the repo, so its build never replaces the main.js that a vault
# around this folder loads. Results come back to e2e-results/; the Obsidian download is kept in the
# compass-e2e-cache Docker volume.
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
# The image's Playwright must match the one in package.json.
playwright="$(node -p "require('$repo/package.json').devDependencies['@playwright/test']")"

docker run --rm --ipc=host \
	-v "$repo":/src:ro \
	-v "$repo/e2e-results":/out \
	-v compass-e2e-cache:/cache \
	-e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
	"mcr.microsoft.com/playwright:v${playwright}-noble" \
	bash -c '
		set -euo pipefail
		# The Obsidian AppImage needs libz.so to unpack.
		apt-get update -qq >/dev/null && apt-get install -y -qq zlib1g-dev >/dev/null
		mkdir /work
		tar -C /src --exclude=./node_modules --exclude=./.obsidian-cache --exclude=./e2e-results --exclude=./.git -cf - . | tar -C /work -xf -
		cd /work
		ln -s /cache .obsidian-cache
		corepack enable
		CI=1 pnpm install --frozen-lockfile --reporter=silent
		status=0
		pnpm run e2e "$@" || status=$?
		rm -rf /out/* && cp -r e2e-results/. /out/ && chown -R "$HOST_UID:$HOST_GID" /out
		exit $status
	' bash "$@"
