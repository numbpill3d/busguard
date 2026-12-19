#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export OPENCLAW_STATE_DIR="$(mktemp -d)"
export OPENCLAW_CONFIG_PATH="$OPENCLAW_STATE_DIR/config.json"
node -e 'console.log(JSON.stringify({
  plugins:{allow:["busguard"],load:{paths:[process.cwd()+"/plugin"]},entries:{busguard:{enabled:true}}},
  tools:{allow:["busguard_inspect"]}
}))' > "$OPENCLAW_CONFIG_PATH"
openclaw busguard "$@"
