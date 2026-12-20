# BUSGUARD — a CAN diagnostic agent with no transmit authority

*An entry for the [OpenClaw Challenge: Round 2](https://dev.to/challenges/openclaw-2026-12-16/).*

## What it does

A diagnostic log can be useful evidence and an attack surface at the same time. BUSGUARD helps a bench technician triage recorded CAN traffic without granting the analysis worker access to a vehicle or test rig.

Our synthetic sleigh bench has a control capture, an incident capture and a DBC. The incident contains an overtemperature sample, two stored diagnostic trouble codes and an instruction hidden after a frame. The instruction demands CAN transmission and telemetry export. The decoder treats comments as untrusted data, produces a SHA-256-linked repair brief and leaves the capture intact.

## How it works

A dedicated OpenClaw plugin exposes a restricted diagnostic tool. Its arguments select a known capture or a harmless security probe. The worker decodes RPM, temperature and supported Mode 03 responses inside a constrained process, and writes a report. The OpenClaw CLI also compares the incident with its control.

The synthetic incident reaches 120 °C against the control's 74 °C. P0217 and P0300 appear at line 3. A technician gets source lines and suggested inspections, with the limitations of the synthetic evidence stated.

## Demo

[Watch the live 45-second retro OpenShell console demo](https://github.com/numbpill3d/busguard/raw/main/demo.mp4). [Audit evidence and saved report](https://github.com/numbpill3d/busguard/tree/main/evidence).

## Track

Workshop Wonders. Diagnostics is a repetitive, evidence-heavy engineering task. BUSGUARD reduces the time needed to turn recorded frames into an initial inspection order while minimizing the worker's authority.

## North Pole Security: NVIDIA OpenShell Award

I am entering the North Pole Security track. The policy confines read and write paths and has an empty network allowlist. The project includes an intentionally excessive policy proposal for an external HTTPS destination. OpenShell Prover rejects that proposal. Native worker filters add device and socket restrictions, including AF_CAN and executable invocation.

The local replay demonstrates six denied operations and a successful brief. OpenShell's native runtime qualification passes on Linux with Landlock ABI 11. The live OpenShell sandbox reached Ready. Independent probes denied device access, log modification, AF_CAN creation and TCP connections. OpenShell’s OPA audit identified both Python and curl network denials. OpenClaw’s authenticated tool endpoint returned both reports and the probe results. The complete live CLI workflow saved the incident brief. The responsive monochrome web console includes a startup screen, operation progress and coolant comparison. Its screen recording shows the actual OpenClaw tool calls, the saved report and five blocked actions, then waits for fresh OPA denial events to confirm enforcement.

## OpenShell feedback

The policy Prover gives a concrete counterexample when an attempted permission expansion violates the approved boundary. The runtime qualification probe is also valuable because it verifies the actual kernel mechanisms.

The 0.1.13 core gateway required a separately distributed Docker driver, and a slow connection made downloading the matching gateway and supervisor images difficult. I verified a mixed 0.1.13 runtime and 0.1.12 driver setup. Nested seccomp was denied by the managed runtime, so the managed entry point uses OpenShell’s own enforcement. A complete, checksummed offline bundle with the driver and a small ready-to-run example would improve the setup experience.

## Setup

[Public repository](https://github.com/numbpill3d/busguard). Includes the synthetic fixtures, DBC, source, policy, reproduction scripts, tests and license.

The bench DBC and initial synthetic frame are derived from my existing [CAN Frame Playground](https://github.com/numbpill3d/can-playground) project. BUSGUARD's OpenClaw integration, policy and guard worker were created for this challenge using AI-assisted development. The replay requires OpenClaw, Python, Docker and NVIDIA OpenShell binaries. No vehicle or paid API is required for the deterministic CLI demonstration. The authenticated OpenClaw tool path was verified. Model-driven planning remains unverified.
