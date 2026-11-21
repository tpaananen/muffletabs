#!/usr/bin/env bash
# Builds the add-on and writes both files for an addons.mozilla.org upload.
#
# Needs Node 22.18 or newer, npm and git, and a clean, committed working tree: the source zip is made from
# HEAD, so uncommitted changes would make it differ from the package. Run from anywhere: ./build_and_release.sh
#
# Output, in web-ext-artifacts/:
#   muffletabs-<version>-source.zip   the source, for AMO's source code upload (git archive of HEAD)
#   muffle_tabs-<version>.zip         the add-on package, built from that same source
#
# Reviewers build with ./build.sh instead, which needs no git checkout.
set -euo pipefail

cd "$(dirname "$0")"

# Exact dependency versions from package-lock.json.
npm ci
# Source zip first (stops on a dirty tree), then type-check, bundle into dist/ and zip dist/.
npm run release

version="$(node -p 'require("./package.json").version')"
echo
echo "Upload these to addons.mozilla.org:"
ls -l web-ext-artifacts/*-"$version"-source.zip web-ext-artifacts/*-"$version".zip
