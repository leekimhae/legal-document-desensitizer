#!/bin/bash
set -euo pipefail

# Keep paths and signing identities as individual arguments, including on Bash 3.2.
exec node "$(dirname "$0")/sign-macos-code.mjs" "$@"
