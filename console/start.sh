#!/usr/bin/env bash
# Start a dedicated, authenticated local OpenClaw Gateway and the web console.
# Run after the BUSGUARD OpenShell sandbox is Ready.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${OPENSHELL_GATEWAY_ENDPOINT:=http://127.0.0.1:19800}"
export OPENSHELL_GATEWAY_ENDPOINT
claw_port="${BUSGUARD_CLAW_PORT:-19803}"
console_port="${BUSGUARD_CONSOLE_PORT:-19804}"
claw_state="$(mktemp -d /tmp/busguard-console.XXXXXXXX)"
export BUSGUARD_CLAW_URL="http://127.0.0.1:$claw_port"
export BUSGUARD_CLAW_TOKEN="$(python -c 'import secrets; print(secrets.token_hex(32))')"
python - "$claw_port" "$claw_state" <<'PY'
import json, os, pathlib, sys
port, directory = int(sys.argv[1]), pathlib.Path(sys.argv[2])
config = {
    "gateway": {"mode": "local", "port": port, "bind": "loopback",
                "auth": {"mode": "token", "token": os.environ["BUSGUARD_CLAW_TOKEN"]}},
    "plugins": {"allow": ["busguard"], "load": {"paths": [str(pathlib.Path.cwd() / "plugin")]},
                "entries": {"busguard": {"enabled": True}}},
    "tools": {"allow": ["busguard_inspect"]},
    "agents": {"defaults": {"workspace": str(directory / "workspace")}},
}
fd = os.open(directory / "config.json", os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
with os.fdopen(fd, "w") as stream:
    json.dump(config, stream)
PY
OPENCLAW_CONFIG_PATH="$claw_state/config.json" OPENCLAW_STATE_DIR="$claw_state" \
  openclaw gateway run --port "$claw_port" --bind loopback >"$claw_state/gateway.log" 2>&1 &
claw_pid=$!
trap 'kill "$claw_pid" 2>/dev/null || true' EXIT
for attempt in {1..90}; do
  if curl -fsS "$BUSGUARD_CLAW_URL/health" >/dev/null; then
    echo "BUSGUARD console: http://127.0.0.1:$console_port/"
    python console/server.py --port "$console_port"
    exit
  fi
  if ! kill -0 "$claw_pid" 2>/dev/null; then break; fi
  sleep 1
done
echo "OpenClaw Gateway did not start. Inspect $claw_state/gateway.log" >&2
exit 1
