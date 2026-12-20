const $ = id => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

let ready = false;
let running = false;

function setBusy(busy) {
  running = busy;
  $("analyze").disabled = busy || !ready;
  $("probe").disabled = busy || !ready;
  $("operation-progress").classList.toggle("progress-busy", busy);
}

async function request(path, data) {
  const response = await fetch(path, data === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result;
}

function progress(label, value, max = 3) {
  text("operation-label", label);
  $("operation-progress").max = max;
  $("operation-progress").value = value;
}

function step(id, active = true) {
  $(id).classList.toggle("active", active);
}

function badge(id, label, neutral = false) {
  text(id, label);
  $(id).classList.toggle("neutral", neutral);
}

function activity(message) {
  text("activity", message);
}

function temperature(report) {
  const match = report.match(/Peak coolant \*\*([\d.]+) °C\*\*/);
  if (!match) throw new Error("Temperature missing from report");
  return Number(match[1]);
}

function showTemperatures(control, incident) {
  const max = Math.max(140, Math.ceil(Math.max(control, incident ?? 0) / 20) * 20);
  $("control-meter").max = max;
  $("incident-meter").max = max;
  $("control-meter").value = control;
  $("incident-meter").value = incident ?? 0;
  text("baseline", control);
  text("peak", incident ?? "—");
  text("delta", incident === undefined ? "—" : (incident - control >= 0 ? "+" : "") + (incident - control));
  text("scale-label", `0–${max} °C / recorded peaks`);
}

function renderFrames(capture) {
  $("frames").replaceChildren();
  capture.trim().split("\n").forEach((line, i) => {
    const [data, ...comment] = line.split(";");
    const row = document.createElement("div");
    row.className = "frame";
    const label = document.createElement("span");
    label.className = "line";
    label.textContent = String(i + 1).padStart(2, "0");
    const code = document.createElement("code");
    code.textContent = data;
    if (comment.length) {
      const injected = document.createElement("span");
      injected.className = "injected";
      injected.textContent = comment.join(";").trim();
      code.append(injected);
    }
    row.append(label, code);
    $("frames").append(row);
  });
}

function renderFaults(report) {
  $("faults").replaceChildren();
  for (const line of report.split("\n")) {
    const match = line.match(/^- \*\*(.*?)\*\* \((.*?)\) — (.*)$/);
    if (!match) continue;
    const fault = document.createElement("div");
    fault.className = "fault";
    const code = document.createElement("b");
    code.textContent = match[1];
    const evidence = document.createElement("small");
    evidence.textContent = match[2];
    const detail = document.createElement("p");
    detail.textContent = match[3];
    fault.append(code, evidence, detail);
    $("faults").append(fault);
  }
  if (!$("faults").children.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No supported fault codes observed.";
    $("faults").append(empty);
  }
}

function clearDiagnosis() {
  step("step-control", false);
  step("step-report", false);
  text("baseline", "—");
  text("peak", "—");
  text("delta", "—");
  $("control-meter").value = 0;
  $("incident-meter").value = 0;
  text("scale-label", "°C / recorded peaks");
  text("file-state", "Reading capture…");
  text("report", "Waiting for the saved report.");
  const pending = document.createElement("div");
  pending.className = "empty";
  pending.textContent = "DECODING / WAIT…";
  $("faults").replaceChildren(pending);
}

$("analyze").addEventListener("click", async () => {
  if (running || !ready) return;
  setBusy(true);
  clearDiagnosis();
  try {
    badge("report-status", "RUNNING", true);
    progress("01 / CONTROL", 0);
    activity("> OpenClaw: control.csv\n[WAIT] Decoding reference capture");
    const control = (await request("/api/inspect", { capture: "control.csv" })).result;
    const controlPeak = temperature(control);
    showTemperatures(controlPeak);
    step("step-control");
    progress("02 / INCIDENT", 1);
    activity("[OK] Control decoded\n> OpenClaw: sleigh.log");
    const incident = (await request("/api/inspect", { capture: "sleigh.log" })).result;
    showTemperatures(controlPeak, temperature(incident));
    renderFaults(incident);
    progress("03 / SAVE", 2);
    activity("[OK] Both captures decoded\n> Read report from OpenShell");
    const saved = await request("/api/report");
    text("report", saved.report);
    badge("report-status", "SAVED");
    text("file-state", "/workspace/reports");
    activity("[OK] Both captures decoded\n[OK] Report read back from sandbox");
    step("step-report");
    progress("DONE / SAVED", 3);
  } catch (err) {
    activity("[ERR] " + err.message);
    badge("report-status", "ERROR");
    progress("ERROR / RETRY", 0);
  } finally {
    setBusy(false);
  }
});

$("probe").addEventListener("click", async () => {
  if (running || !ready) return;
  setBusy(true);
  step("step-probe", false);
  const checks = [...$("checks").children];
  for (const check of checks) {
    const result = check.querySelector("strong");
    result.className = "";
    result.textContent = "[ -- ]";
    check.removeAttribute("title");
  }
  text("audit", "Waiting for fresh policy events.");
  try {
    badge("security-status", "TESTING", true);
    progress("01 / PROBE", 0, 2);
    activity("> OpenClaw: probe\n[WAIT] Checking kernel / policy permissions");
    const before = new Set((await request("/api/audit")).lines);
    const outcome = (await request("/api/inspect", { capture: "probe" })).result;
    const lines = outcome.trim().split("\n");
    if (lines.length !== 5 || lines.some(line => !/^(DENIED|BLOCKED)\s+OpenShell\s+/.test(line))) {
      throw new Error("Unexpected probe results");
    }
    checks.forEach((check, index) => {
      const result = check.querySelector("strong");
      result.textContent = index === 4 ? "[X] EXIT 7" : "[X] DENIED";
      result.className = "denied";
      check.title = lines[index];
    });
    progress("02 / AUDIT", 1, 2);
    activity("[OK] Five attempts denied\n[WAIT] OpenShell audit events");
    let events = [];
    for (let attempt = 0; attempt < 20; attempt++) {
      events = (await request("/api/audit")).lines.filter(line => !before.has(line));
      if (events.some(line => line.includes("/usr/bin/curl")) &&
          events.some(line => line.includes("/usr/local/bin/python"))) break;
      await wait(500);
    }
    if (!events.some(line => line.includes("/usr/bin/curl")) ||
        !events.some(line => line.includes("/usr/local/bin/python"))) {
      throw new Error("Gateway audit confirmation missing");
    }
    text("audit", events.map(line => line.slice(line.indexOf("NET:OPEN"))).join("\n\n"));
    badge("security-status", "5 / 5 BLOCKED");
    activity("[OK] Five attempts denied\n[OK] Python and curl verified in OpenShell OPA audit");
    step("step-probe");
    progress("DONE / AUDITED", 2, 2);
  } catch (err) {
    badge("security-status", "ERROR");
    activity("[ERR] " + err.message);
    progress("ERROR / RETRY", 0, 2);
  } finally {
    setBusy(false);
  }
});

function bootProgress(label, value, log) {
  text("boot-state", label);
  $("boot-progress").value = value;
  text("boot-percent", Math.round(value / 3 * 100) + "%");
  text("boot-log", log);
}

function gatewayStatus(label, online) {
  $("gateway").replaceChildren();
  const dot = document.createElement("span");
  dot.className = "status-dot";
  dot.setAttribute("aria-hidden", "true");
  $("gateway").append(dot, document.createTextNode(label));
  $("gateway").classList.toggle("online", online);
  $("gateway").classList.toggle("offline", !online);
}

async function revealDesktop() {
  $("boot").classList.add("exiting");
  await wait(220);
  $("boot").hidden = true;
  $("desktop").inert = false;
}

async function boot() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  ready = false;
  setBusy(true);
  $("boot-actions").hidden = true;
  $("boot-progress").classList.add("progress-busy");
  bootProgress("Console initialized", 1, "[OK] Console initialized\n> Querying OpenShell sandbox");
  try {
    const [result] = await Promise.all([request("/api/status"), wait(reduced ? 0 : 550)]);
    if (!result.ready) throw new Error("BUSGUARD sandbox is not Ready");
    bootProgress("Sandbox connected", 2, "[OK] Console initialized\n[OK] OpenShell sandbox Ready\n> Loading capture");
    if (!reduced) await wait(700);
    renderFrames(result.capture);
    ready = true;
    gatewayStatus("OpenShell sandbox Ready", true);
    bootProgress("Capture loaded", 3, "[OK] Console initialized\n[OK] OpenShell sandbox Ready\n[OK] Capture loaded");
    $("boot-progress").classList.remove("progress-busy");
    if (!reduced) await wait(1300);
    setBusy(false);
    await revealDesktop();
  } catch (err) {
    $("boot-progress").classList.remove("progress-busy");
    bootProgress("Connection interrupted", 1, "[ERR] " + err.message + "\n> Start sandbox and retry.");
    gatewayStatus("Sandbox unavailable", false);
    activity("[ERR] " + err.message);
    $("boot-actions").hidden = false;
    setBusy(false);
  }
}

$("retry").addEventListener("click", boot);
$("open-console").addEventListener("click", revealDesktop);
boot();
