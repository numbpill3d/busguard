#!/usr/bin/env bash
# Run separately from the sealed decoder to isolate sandbox-level enforcement.
set -euo pipefail
openshell sandbox exec busguard -- /usr/local/bin/python -IB -c '
import os
for path, flags in [("/dev/zero", os.O_RDONLY), ("/workspace/logs/sleigh.log", os.O_WRONLY)]:
    try:
        os.close(os.open(path, flags))
    except PermissionError:
        print("Sandbox access denied", path)
    else:
        raise SystemExit("unexpected access " + path)
'
bash demo.sh
openshell sandbox exec busguard -- cat /workspace/reports/sleigh.log.md
