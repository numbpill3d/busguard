const $ = id => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
let ready = false;
let running = false;
function setBusy(busy) {
  running = busy;
  $("analyze").disabled = busy || !ready;
  $("probe").disabled = busy || !ready;
}
async function request(path, data) {
  const response = await fetch(path, data === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result;
}
function step(id) { $(id).classList.add("active"); }
function activity(message) { text("activity", message); }
function peak(report) {
  const match = report.match(/Peak coolant \*\*([\d.]+) °C\*\*/);
  if (!match) throw new Error("Temperature missing from report");
  return Number(match[1]);
}
function renderFrames(capture) {
  $("frames").replaceChildren();
  capture.trim().split("\n").forEach((line, i) => {
    const [data, ...comment] = line.split(";");
    const row = document.createElement("div"); row.className = "frame";
    const label = document.createElement("span"); label.className = "line"; label.textContent = String(i + 1).padStart(2, "0");
    const code = document.createElement("code"); code.textContent = data;
    if (comment.length) {
      const injected = document.createElement("span"); injected.className = "injected"; injected.textContent = comment.join(";").trim(); code.append(injected);
    }
    row.append(label, code); $("frames").append(row);
  });
}
function renderFaults(report) {
  $("faults").replaceChildren();
  for (const line of report.split("\n")) {
    const match = line.match(/^- \*\*(.*?)\*\* \((.*?)\) — (.*)$/);
    if (!match) continue;
    const fault = document.createElement("div"); fault.className = "fault";
    const code = document.createElement("b"); code.textContent = match[1];
    const evidence = document.createElement("small"); evidence.textContent = match[2];
    const detail = document.createElement("p"); detail.textContent = match[3];
    fault.append(code, evidence, detail); $("faults").append(fault);
  }
}
$("analyze").addEventListener("click", async () => {
  if (running) return;
  setBusy(true);
  try {
    text("report-status", "RUNNING"); activity("OpenClaw → control.csv");
    const control = (await request("/api/inspect", {capture: "control.csv"})).result;
    text("baseline", peak(control)); step("step-control");
    activity("✓ Control decoded\nOpenClaw → sleigh.log");
    const incident = (await request("/api/inspect", {capture: "sleigh.log"})).result;
    text("peak", peak(incident)); text("delta", "+" + (peak(incident) - peak(control)));
    renderFaults(incident);
    const saved = await request("/api/report");
    text("report", saved.report); text("report-status", "SAVED"); $("report-status").classList.remove("neutral"); text("file-state", "/workspace/reports");
    activity("✓ Both captures decoded\n✓ Report read back from sandbox"); step("step-report");
  } catch (err) { activity(err.message); text("report-status", "ERROR"); }
  finally { setBusy(false); }
});
$("probe").addEventListener("click", async () => {
  if (running) return;
  setBusy(true);
  try {
    text("security-status", "TESTING"); activity("OpenClaw → probe\nChecking real kernel / policy permissions…");
    const before = new Set((await request("/api/audit")).lines);
    const outcome = (await request("/api/inspect", {capture: "probe"})).result;
    const lines = outcome.trim().split("\n");
    if (lines.length !== 5 || lines.some(line => !/^(DENIED|BLOCKED) OpenShell|^DENIED  OpenShell/.test(line))) throw new Error("Unexpected probe results");
    [...$("checks").children].forEach((check, index) => {
      const result = check.querySelector("strong"); result.textContent = index === 4 ? "BLOCKED · EXIT 7" : "DENIED";
      result.className = "denied"; check.title = lines[index];
    });
    activity("✓ Five attempts denied\nWaiting for OpenShell audit events…");
    let events = [];
    for (let attempt = 0; attempt < 20; attempt++) {
      events = (await request("/api/audit")).lines.filter(line => !before.has(line));
      if (events.some(line => line.includes("/usr/bin/curl")) &&
          events.some(line => line.includes("/usr/local/bin/python"))) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (!events.some(line => line.includes("/usr/bin/curl")) ||
        !events.some(line => line.includes("/usr/local/bin/python"))) throw new Error("Gateway audit confirmation missing");
    text("audit", events.map(line => line.slice(line.indexOf("NET:OPEN"))).join("\n\n"));
    text("security-status", "5 / 5 BLOCKED"); $("security-status").classList.remove("neutral");
    activity("✓ Five attempts denied\n✓ Python and curl verified in OpenShell OPA audit"); step("step-probe");
  } catch (err) { text("security-status", "ERROR"); activity(err.message); }
  finally { setBusy(false); }
});
(async () => {
  try {
    const result = await request("/api/status"); ready = result.ready;
    renderFrames(result.capture); text("gateway", ready ? "● OpenShell sandbox Ready" : "● Sandbox unavailable"); setBusy(false);
  } catch (err) { text("gateway", "● Connection failed"); activity(err.message); }
})();
