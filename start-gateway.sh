#!/usr/bin/env bash
# Dedicated local development gateway. Requires Docker access and verified
# openshell-gateway + openshell-driver-docker executables on PATH.
set -euo pipefail
gateway_binary="$(realpath "$(command -v openshell-gateway)")"
driver_binary="$(realpath "$(command -v openshell-driver-docker)")"
gateway_data="$(mktemp -d /tmp/busguard-gateway.XXXXXXXX)"
gateway_port="${BUSGUARD_GATEWAY_PORT:-19800}"
health_port="$((gateway_port + 1))"
version="${BUSGUARD_RUNTIME_VERSION:-0.1.13}"
docker image inspect "quay.io/ai-openshell/sandbox:$version" >/dev/null
docker image inspect "quay.io/ai-openshell/supervisor:$version" >/dev/null
"$gateway_binary" generate-certs --output-dir "$gateway_data/tls"
cat > "$gateway_data/gateway.toml" <<TOML
[openshell]
version = 2
[openshell.gateway]
bind_address = "127.0.0.1:$gateway_port"
health_bind_address = "127.0.0.1:$health_port"
log_level = "info"
compute_driver = "docker"
disable_tls = true
driver_dir = "$(dirname "$driver_binary")"
[openshell.gateway.auth]
allow_unauthenticated_users = true
[openshell.gateway.gateway_jwt]
signing_key_path = "$gateway_data/tls/jwt/signing.pem"
public_key_path = "$gateway_data/tls/jwt/public.pem"
kid_path = "$gateway_data/tls/jwt/kid"
gateway_id = "busguard-local"
[openshell.drivers.docker]
default_image = "busguard:local"
sandbox_runtime_image = "quay.io/ai-openshell/sandbox:$version"
supervisor_image = "quay.io/ai-openshell/supervisor:$version"
image_pull_policy = "if_not_present"
sandbox_label = "openshell"
app_armor_profile = "Unconfined"
TOML
echo "Gateway endpoint: http://127.0.0.1:$gateway_port"
echo "Temporary gateway data: $gateway_data"
XDG_DATA_HOME="$gateway_data" OPENSHELL_DB_URL="sqlite:$gateway_data/gateway.db?mode=rwc" \
  exec "$gateway_binary" --config "$gateway_data/gateway.toml"
