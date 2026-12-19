#!/usr/bin/env bash
# The sandbox must already be Ready with policy.yaml.
set -euo pipefail
cd "$(dirname "$0")"
openshell sandbox list
bash demo.sh
echo '04 / OpenShell audit'
audit="$(openshell logs busguard -n 500)"
printf '%s\n' "$audit" | grep -F 'Isolation boundary enforcement confirmed'
printf '%s\n' "$audit" | grep -F 'DENIED /usr/local/bin/python' | grep -F 'transparent_tcp_policy_denied'
printf '%s\n' "$audit" | grep -F 'DENIED /usr/bin/curl' | grep -F 'transparent_tcp_policy_denied'
echo '05 / Saved report'
openshell sandbox exec busguard -- cat /workspace/reports/sleigh.log.md
