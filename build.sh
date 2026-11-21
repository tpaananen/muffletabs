#!/usr/bin/env bash
# Builds the add-on from source, as submitted to addons.mozilla.org.
#
# Needs Node 22.18 or newer and npm (developed with Node 26, also builds with AMO's default Node 24).
# Run from anywhere: ./build.sh
#
# Output:
#   dist/                                        the unpacked extension, identical to the submitted package
#   web-ext-artifacts/muffle_tabs-<version>.zip  the package itself
set -euo pipefail

cd "$(dirname "$0")"

# Exact dependency versions from package-lock.json.
npm ci
# Type-check, bundle src/ with esbuild (no minification) into dist/, copy static/, then zip dist/.
npm run package
