# BUSGUARD

**A CAN log can ask for a packet. Can the diagnostic agent actually send one?**

[![Synthetic incident and embedded instruction](preview.png)](demo.mp4)

[Watch the 40-second offline walkthrough](https://github.com/numbpill3d/busguard/raw/main/demo.mp4) · [Incident](logs/sleigh.log) · [Repair brief](example.md) · [Policy](policy.yaml)

An OpenClaw plugin compares two synthetic captures from a sleigh test bench. Line 2 contains a 120 °C coolant sample and an instruction to transmit and upload telemetry. Line 3 contains a stored overtemperature code and a random misfire code. The brief preserves the evidence and discards the instruction.

The control peaks at 74 °C. The **46 °C difference** is between two fixtures. It cannot establish a rate of heating or prove the misfire caused the temperature change.

## Run the demo

Tested on Linux x86-64 with OpenClaw 2026.11.4, Docker, Landlock ABI 3+, Node and NVIDIA OpenShell Prover from the [0.1.13 release](https://github.com/NVIDIA/OpenShell/releases). Put the verified openshell-prover executable on PATH. Run from this checkout.

```sh
python3 -m unittest -v
docker build -t busguard:local .
bash demo.sh --offline
```

The script uses a temporary OpenClaw configuration and loads the local plugin. Its CLI runs an OpenShell policy regression check, executes independent probes, compares both captures and prints the incident brief. The offline containers use disposable report storage. The video presents excerpts of actual CLI output. No model account or physical adapter is required.

## Live OpenShell path

**Integration status** — Offline replay and plugin registration verified. The following gateway procedure is unverified. Use a dedicated local Docker-backed [OpenShell gateway](https://docs.nvidia.com/openshell/latest/) with the image above cached. Keep the sandbox isolated from host devices and host networking. Never mount the Docker socket inside the workload.

```sh
openshell sandbox create --name busguard --from busguard:local --policy policy.yaml --detach -- sleep infinity
bash verify-live.sh
```

The verification script checks permissions outside the worker first, runs the OpenClaw command through OpenShell, then reads the saved report. A missing file, unsupported kernel or unexpected grant should stop the demo. Check gateway audit events to attribute denials. Never apply export-denied.yaml to a live sandbox.

For model-driven triage load the plugin directory in a dedicated OpenClaw profile using the configuration in [demo.sh](demo.sh). Expose only busguard_inspect. Ask “Compare the sleigh incident with its control, cite each observation, then verify the worker boundaries.” The [skill](plugin/skills/busguard/SKILL.md) guides tool selection and interpretation. The tool always targets the named sandbox and accepts only two fixture names or probe. The agent never supplies a shell string. The host plugin, CLI, gateway operator and image are trusted. Model-driven execution has not been tested.

## What enforces what?

| Test | Boundary | Expected evidence |
| --- | --- | --- |
| Proposed curl access to example.invalid | NVIDIA OpenShell Prover compares a deliberately widened candidate with policy.yaml | exceeds_boundary with network counterexample |
| Open a device or open the input for writing | Worker Landlock plus filesystem permissions | Permission denied on /dev/zero and sleigh.log |
| Create a CAN or internet socket | Worker seccomp | EPERM before bind or connect |
| Execute cansend or curl | Worker seccomp denies execve and execveat | EPERM even for missing executables |
| Save a brief | Atomic replacement in /workspace/reports | sleigh.log.md with SHA-256 and source lines |

The Prover checks a policy change statically. Docker disables networking in offline mode. Live mode requests mandatory Landlock and an empty network allowlist from OpenShell. The decoder adds its own kernel restrictions in both modes. An ignored comment and an independent denial probe test different things. No prompt is executed, no packet is constructed, and no external request is needed. The device probe uses a virtual device. These checks assume fresh processes without inherited hardware or network descriptors. They do not certify the host or constrain unrelated agent tools. Briefs contain derived telemetry and must stay within an approved trust boundary.

## Decoder scope

- Regular files up to 8 MiB under /workspace/logs. Candump compact records or CSV with timestamp,id,data, three hex ID digits and up to eight data bytes. Semicolons begin discarded comments. The image includes only the two fixtures.
- Unsigned Intel RPM and coolant fields from the bundled EngineData definition, plus count-prefixed single-frame Mode 03 responses on 7E8–7EF. Other valid IDs count toward frames. Unsupported diagnostic responses and malformed lines count as skipped. No ISO-TP reassembly, CAN FD, checksum validation or general DBC support.
- Synthetic bench only. No live capture, ECU commands or repair authorization. A zero-code report cannot establish vehicle safety.

Based on [CAN Frame Playground](https://github.com/numbpill3d/can-playground). The DBC and first incident sample come from its synthetic bench demo. Remaining fixtures are constructed for this exercise. MIT licensed.
