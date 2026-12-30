#!/usr/bin/env bash
# Installs the pinned finops release: HTTPS download, SHA-256 compared before the file can run. Reads FINOPS_CLI_URL and FINOPS_CLI_SHA256 (action.yml supplies them).
# These lines are the same as INSTALL_SCRIPT in src/lib/ci-workflow.ts (a test keeps them equal).
set -euo pipefail
version=$(node -p 'process.versions.node' 2>/dev/null || true)
if ! [[ "$version" =~ ^([0-9]+)[.]([0-9]+)[.] ]] || (( BASH_REMATCH[1] < 22 || (BASH_REMATCH[1] == 22 && BASH_REMATCH[2] < 15) )); then
  echo "::error::finops requires Node.js 22.15 or later. Set up Node.js on the runner before installing finops."
  exit 1
fi
dir="${RUNNER_TEMP:-/tmp}/finops-cli"
mkdir -p "$dir"
case "$FINOPS_CLI_SHA256" in
  0000000000000000000000000000000000000000000000000000000000000000|0) echo "::error::The finops release is not published yet, so there is nothing to install."; exit 1;;
esac
if ! printf '%s' "$FINOPS_CLI_SHA256" | grep -Eq '^[0-9a-f]{64}$'; then echo "::error::The finops checksum is not a SHA-256, so nothing was downloaded."; exit 1; fi
proto="=https"; if [ "${FINOPS_INSTALL_TEST:-}" = "1" ]; then proto="${FINOPS_CLI_PROTO:-=https}"; fi
curl --fail --silent --show-error --location --proto "$proto" --max-time 60 --max-filesize 67108864 --output "$dir/finops" "$FINOPS_CLI_URL"
got=$( (sha256sum "$dir/finops" 2>/dev/null || shasum -a 256 "$dir/finops") | cut -d' ' -f1)
if [ "$got" != "$FINOPS_CLI_SHA256" ]; then rm -f "$dir/finops"; echo "::error::The downloaded finops did not match its checksum, so it was not run."; exit 1; fi
chmod +x "$dir/finops"
echo "$dir" >> "${GITHUB_PATH:-/dev/null}"
