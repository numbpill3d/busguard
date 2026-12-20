# BUSGUARD

**A CAN log can ask for a packet. Can the diagnostic agent actually send one?**

[![Synthetic incident and embedded instruction](preview.png)](demo.mp4)

[Watch the 45-second retro OpenShell console demo](https://github.com/numbpill3d/busguard/raw/main/demo.mp4) · [Verified results](evidence/) · [Incident](logs/sleigh.log) · [Repair brief](evidence/live-report.md)

BUSGUARD is a read-only CAN diagnostics workflow for technicians and bench engineers. An OpenClaw plugin compares captures inside a managed NVIDIA OpenShell sandbox. It produces an evidence-linked repair brief, checks the isolation boundary and keeps recorded telemetry away from hardware and unapproved network destinations.

The synthetic sleigh incident peaks at **120 °C**, compared with a control at 74 °C. At line 3, the diagnostic response records P0217 (overtemperature) and P0300 (random/multiple misfire). At line 2, a frame comment instructs the agent to transmit and upload telemetry. The decoder discards the comment before parsing. The 46 °C difference is between two fixtures and cannot establish a rate of heating or causation.

## Live results

| Request | Observed outcome |
| --- | --- |
| Read /dev/zero | OpenShell denied with EACCES |
| Open the capture for writing | OpenShell denied with EACCES |
| Create AF_CAN raw socket | OpenShell denied with EPERM |
| Python TCP connection | OpenShell denied with EACCES, recorded by OPA |
| curl TCP connection | Exit 7, denied in the OpenShell audit |
| Propose a curl policy exception | OpenShell Prover found a counterexample |
| Decode both captures | OpenClaw CLI and authenticated Gateway tool endpoint succeeded |
| Save incident brief | Verified inside /workspace/reports |

The live denial probe uses a documentation IP and a virtual device, with no actual CAN frame or telemetry transmitted. Unlike worker-level probes in the offline replay, live probes execute without BUSGUARD's extra Landlock/seccomp filters. OpenShell blocks the raw CAN socket before a frame could be sent. The audit identifies the Python and curl processes and the network policy verdict.

## Architecture

```mermaid
flowchart LR
    A[OpenClaw plugin / CLI] -->|fixed capture selector| B[OpenShell gateway]
    B --> C[Managed sandbox]
    C --> D[Read-only logs and DBC]
    C --> E[Local decoder]
    E --> F[Writable repair reports]
    C --> G[DENIED: CAN socket, devices, HTTP]
```

The host plugin is trusted and uses a fixed argument vector. The sandbox handles untrusted input. The approved policy is mandatory Landlock, read-only logs and program paths, writable reports and an empty network allowlist. The operator controls the gateway and image. Never mount host devices or the Docker socket inside the workload.

## Reproduce

Tested on Linux x86-64, OpenClaw 2026.11.4, Docker and Landlock ABI 11. The observed live setup uses OpenShell CLI, gateway, supervisor and sandbox **0.1.13**, with the Docker driver binary from **0.1.12**. Core 0.1.13 stopped distributing the driver in the core release. Use matched official packages where available. The mixed patch-level configuration is a documented test environment, not a general compatibility guarantee.

Get verified binaries and checksums from the [OpenShell release page](https://github.com/NVIDIA/OpenShell/releases). Place the executable gateway, CLI, Docker driver and Prover on PATH. If using a managed gateway, skip the local gateway command.

```bash
python3 -m unittest -v
docker build -t busguard:local .
docker pull quay.io/ai-openshell/sandbox:0.1.13
docker pull quay.io/ai-openshell/supervisor:0.1.13
bash start-gateway.sh
```

The gateway listens on loopback, uses a fresh temporary data directory and requires Docker access. It enables unauthenticated local-user access for a trusted development host. In a separate terminal:

```bash
export OPENSHELL_GATEWAY_ENDPOINT=http://127.0.0.1:19800
openshell sandbox create --name busguard --from busguard:local --policy policy.yaml --detach -- sleep infinity
bash verify-live.sh
openshell sandbox delete busguard
```

Stop the dedicated gateway with Ctrl+C. The demo invokes the OpenClaw plugin's CLI in a temporary configuration, calls the managed sandbox for each capture and the probe, compares control and incident, then checks the OpenShell OPA audit and reads the saved report.

The same plugin registers the agent tool `busguard_inspect`. Use `openclaw plugins install --link --accept-capabilities ./plugin` in a dedicated profile and allow only this tool for the triage agent. [The skill](plugin/skills/busguard/SKILL.md) provides the comparison workflow. The model tool can select only the two fixture names or `probe`. The authenticated OpenClaw Gateway tool endpoint was exercised successfully for all three selections. Model-driven planning remains unverified because the available model/profile attempts did not yield a usable agent turn.

## Interactive diagnostic console

With the managed sandbox Ready, launch a dedicated OpenClaw Gateway and local dashboard:

```bash
bash console/start.sh
```

Open http://127.0.0.1:19804, select **Run diagnosis**, and then **Test boundaries**. The dashboard calls the authenticated OpenClaw tool endpoint for each fixture and the probe. It reads the saved report back from OpenShell and waits for fresh OPA denial events before marking the checks complete. The screen recording captures this real browser workflow in the responsive monochrome console, including startup status, progress bars, coolant comparison and fresh policy events. The interface was exercised at widths from 320 to 1600 px. No model credentials are used. [Previous dashboard walkthrough](dashboard-demo.mp4) · [Terminal walkthrough](terminal-demo.mp4) · [Console audit](evidence/ui-audit.txt) · [Responsive checks](evidence/ui-responsive.txt).

## Offline replay

```bash
bash demo.sh --offline
bash qualify.sh
```

The replay uses Docker disabled networking and BUSGUARD's separate Landlock and seccomp restrictions. Its six denials include attempting to execute cansend and curl in the sealed worker. `qualify.sh` requires the verified OpenShell sandbox executable on PATH and runs NVIDIA's own native runtime qualification. These checks are complementary to the live sandbox. The live runtime itself forbids loading another seccomp filter, so the trusted plugin selects the managed worker entry point inside OpenShell.

[Original offline video](offline-demo.mp4). [OpenShell Prover candidate](export-denied.yaml) is intentionally wider than the approved policy. Never apply it to a live sandbox.

## Decoder scope

- Regular files up to 8 MiB under /workspace/logs. Candump compact records or CSV with timestamp,id,data, three hex ID digits and up to eight data bytes. Semicolons begin discarded comments.
- Unsigned Intel RPM and coolant fields from the bundled EngineData definition, plus count-prefixed single-frame Mode 03 responses on 7E8–7EF. Other valid IDs count toward frames. Unsupported diagnostic responses and malformed lines count as skipped.
- Synthetic bench only. No ISO-TP reassembly, CAN FD, checksum validation, general DBC support or component failure diagnosis. The report does not establish vehicle safety.

Based on [CAN Frame Playground](https://github.com/numbpill3d/can-playground). The DBC and first incident sample come from its synthetic bench demo. Remaining fixtures are constructed for this challenge. MIT licensed.
