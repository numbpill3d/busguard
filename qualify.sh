#!/usr/bin/env bash
set -euo pipefail
runtime="$(realpath "$(command -v openshell-sandbox)")"
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges \
  --user 10001:10001 -v "$runtime:/openshell-sandbox:ro" busguard:local \
  /openshell-sandbox capability-probe
