/**
 * src/report/html.mjs — Self-contained HTML dashboard (inline CSS/JS, no CDN assets).
 * Night-operations visual design. All untrusted content is escaped.
 * Includes agent narration notes when present.
 */

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function statusBadge(status) {
  const map = {
    success:  ["badge-ok",   "✅ success"],
    failed:   ["badge-fail", "❌ failed"],
    timed_out:["badge-warn", "⏱ timed_out"],
    OK:       ["badge-ok",   "OK"],
    ERROR:    ["badge-fail", "ERROR"],
    WARN:     ["badge-warn", "WARN"],
    NONE:     ["badge-none", "NONE"],
  };
  const [cls, label] = map[status] ?? ["badge-none", esc(status)];
  return `<span class="${cls}">${label}</span>`;
}

function formatDuration(ms) {
  if (!ms || ms < 0) return "0s";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1_000);
  return [h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(" ");
}

export function renderHtml(evidence) {
  const {
    runId, startedAt, endedAt, model, publishEnabled,
    issues = [], skipped = [], receipts = [],
    verifierResult, prLinks = [], crashEvents = [],
    scoutNote, repairNote, verifierNote, reporterHandover,
  } = evidence;

  const start = new Date(startedAt ?? endedAt ?? Date.now());
  const end   = new Date(endedAt ?? Date.now());
  const uptimeMs = end - start;
  const gate = verifierResult?.gateStatus ?? "N/A";
  const passed = verifierResult?.overallPassed ?? false;

  const repairRows = receipts.length === 0
    ? `<tr><td colspan="5" class="empty">No repairs attempted</td></tr>`
    : receipts.map((r) => `
      <tr>
        <td><code>${esc(r.issueKey)}</code></td>
        <td><code>${esc(r.rule)}</code></td>
        <td>${statusBadge(r.status)}</td>
        <td><code>${esc(r.sessionId)}</code></td>
        <td>${(r.changedFiles ?? []).map((f) => `<code>${esc(f)}</code>`).join(", ") || "—"}</td>
      </tr>`).join("\n");

  const verifyRows = (verifierResult?.verifications ?? []).length === 0
    ? `<tr><td colspan="5" class="empty">No verifications run</td></tr>`
    : (verifierResult?.verifications ?? []).map((v) => `
      <tr>
        <td><code>${esc(v.issueKey)}</code></td>
        <td>${v.passed ? '<span class="badge-ok">✅ pass</span>' : '<span class="badge-fail">❌ fail</span>'}</td>
        <td>${v.diffLines ?? 0}</td>
        <td>${v.testsPassed ? '<span class="badge-ok">✅</span>' : '<span class="badge-fail">❌</span>'}</td>
        <td>${esc(v.reason)}</td>
      </tr>`).join("\n");

  const prSection = prLinks.length > 0
    ? prLinks.map((url) => `<li><a href="${esc(url)}" target="_blank">${esc(url)}</a></li>`).join("\n")
    : `<li class="empty">${publishEnabled ? "No PRs created." : "Publication disabled."}</li>`;

  const crashSection = crashEvents.length > 0
    ? crashEvents.map((e) => `<li><strong>${esc(e.kind)}</strong> at ${esc(e.at)}: ${esc(e.detail)}</li>`).join("\n")
    : `<li class="empty">No crash/resume events.</li>`;

  const agentNotesHtml = [
    `<p class="agent-notes-disclaimer">&#9888;&#65039; <strong>Model-generated — advisory only.</strong> Counts, statuses and file names in Sections 1–7 are authoritative (deterministic tool output).</p>`,
    scoutNote    ? `<p><strong>Scout:</strong> ${esc(scoutNote)}</p>` : "",
    repairNote   ? `<p><strong>Repair Lead:</strong> ${esc(repairNote)}</p>` : "",
    verifierNote ? `<p><strong>Verifier:</strong> ${esc(verifierNote)}</p>` : "",
  ].filter(Boolean).join("\n") || `<p class="empty">No agent notes.</p>`;

  const handoverHtml = reporterHandover
    ? esc(reporterHandover)
    : buildHandoverHtml(evidence);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>🌙 NightShift Ledger — ${esc(runId)}</title>
<style>
:root {
  --bg:       #0d1117;
  --surface:  #161b22;
  --border:   #30363d;
  --text:     #c9d1d9;
  --muted:    #8b949e;
  --accent:   #58a6ff;
  --ok:       #3fb950;
  --fail:     #f85149;
  --warn:     #d29922;
  --code-bg:  #1f2428;
}
* { box-sizing: border-box; }
body { background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 0; padding: 1rem; }
h1 { color: var(--accent); border-bottom: 1px solid var(--border); padding-bottom: .5rem; }
h2 { color: var(--text); font-size: 1.1rem; margin-top: 2rem; border-left: 3px solid var(--accent); padding-left: .6rem; }
.meta-grid { display: flex; flex-wrap: wrap; gap: .5rem; margin: 1rem 0; }
.meta-card { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: .6rem 1rem; min-width: 160px; }
.meta-card .label { color: var(--muted); font-size: .75rem; text-transform: uppercase; }
.meta-card .value { font-size: 1rem; font-weight: 600; margin-top: 2px; }
table { width: 100%; border-collapse: collapse; background: var(--surface); border-radius: 6px; overflow: hidden; margin: .5rem 0; }
th { background: #21262d; color: var(--muted); font-size: .8rem; text-transform: uppercase; padding: .5rem .75rem; text-align: left; }
td { padding: .5rem .75rem; border-top: 1px solid var(--border); font-size: .9rem; }
code { background: var(--code-bg); border-radius: 4px; padding: 1px 5px; font-size: .85em; }
.badge-ok   { background: #1a3d1a; color: var(--ok);   border-radius: 12px; padding: 1px 8px; font-size: .8rem; }
.badge-fail { background: #3d1a1a; color: var(--fail); border-radius: 12px; padding: 1px 8px; font-size: .8rem; }
.badge-warn { background: #3d2e0a; color: var(--warn); border-radius: 12px; padding: 1px 8px; font-size: .8rem; }
.badge-none { background: var(--surface); color: var(--muted); border-radius: 12px; padding: 1px 8px; font-size: .8rem; }
.empty { color: var(--muted); font-style: italic; }
ul { list-style: none; padding: 0; margin: 0; }
ul li { padding: .3rem 0; border-bottom: 1px solid var(--border); }
ul li:last-child { border-bottom: none; }
.status-banner { padding: 1rem; border-radius: 8px; margin: 1rem 0; font-size: 1.1rem; font-weight: 600; }
.status-pass { background: #1a3d1a; color: var(--ok); border: 1px solid var(--ok); }
.status-fail { background: #3d1a1a; color: var(--fail); border: 1px solid var(--fail); }
.handover { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 1rem; margin: 1rem 0; color: var(--muted); font-style: italic; }
.agent-notes { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 1rem; margin: 1rem 0; }
.agent-notes p { margin: .4rem 0; }
.agent-notes-disclaimer { color: var(--warn); font-size: .85rem; border: 1px solid var(--warn); border-radius: 4px; padding: .4rem .7rem; background: #3d2e0a; }
footer { margin-top: 2rem; color: var(--muted); font-size: .8rem; border-top: 1px solid var(--border); padding-top: .5rem; }
</style>
</head>
<body>

<h1>🌙 NightShift Ledger — Morning Report</h1>

<div class="status-banner ${passed ? "status-pass" : "status-fail"}">
  ${passed ? "✅ Run completed: all gates passed." : "❌ Run completed: verification blocked."}
</div>

<h2>Run Metadata</h2>
<div class="meta-grid">
  <div class="meta-card"><div class="label">Run ID</div><div class="value"><code>${esc(runId)}</code></div></div>
  <div class="meta-card"><div class="label">Started</div><div class="value">${esc(startedAt ?? "—")}</div></div>
  <div class="meta-card"><div class="label">Ended</div><div class="value">${esc(endedAt ?? "—")}</div></div>
  <div class="meta-card"><div class="label">Uptime</div><div class="value">${formatDuration(uptimeMs)}</div></div>
  <div class="meta-card"><div class="label">Model</div><div class="value"><code>${esc(model)}</code></div></div>
  <div class="meta-card"><div class="label">Publish</div><div class="value">${publishEnabled ? "✅ on" : "❌ off"}</div></div>
</div>

<h2>SonarQube Issues</h2>
<div class="meta-grid">
  <div class="meta-card"><div class="label">Found</div><div class="value">${issues.length + skipped.length}</div></div>
  <div class="meta-card"><div class="label">Actionable</div><div class="value">${issues.length}</div></div>
  <div class="meta-card"><div class="label">Skipped</div><div class="value">${skipped.length}</div></div>
</div>

<h2>Repairs</h2>
<table>
  <tr><th>Issue</th><th>Rule</th><th>Status</th><th>Session</th><th>Files</th></tr>
  ${repairRows}
</table>

<h2>Verification</h2>
<div class="meta-grid">
  <div class="meta-card"><div class="label">SQ Gate</div><div class="value">${statusBadge(gate)}</div></div>
  <div class="meta-card"><div class="label">All Tests</div><div class="value">${verifierResult?.verifications?.every?.((v) => v.testsPassed) ? "✅" : "❌"}</div></div>
  <div class="meta-card"><div class="label">Diffs OK</div><div class="value">${verifierResult?.verifications?.every?.((v) => v.diffBounded) ? "✅" : "❌"}</div></div>
</div>
<table>
  <tr><th>Issue</th><th>Gate</th><th>Diff Lines</th><th>Tests</th><th>Reason</th></tr>
  ${verifyRows}
</table>

<h2>Pull Requests</h2>
<ul>${prSection}</ul>

<h2>Crash / Resume Events</h2>
<ul>${crashSection}</ul>

<h2>Agent Notes</h2>
<div class="agent-notes">${agentNotesHtml}</div>

<h2>Night-Shift Handover</h2>
<div class="handover">${handoverHtml}</div>

<footer>
  Generated by NightShift Ledger from actual run evidence &mdash; Run ID: <code>${esc(runId)}</code>
</footer>
</body>
</html>`;
}

function buildHandoverHtml(evidence) {
  const repairs = (evidence.receipts ?? []).length;
  const success = (evidence.receipts ?? []).filter((r) => r.status === "success").length;
  const gate = evidence.verifierResult?.gateStatus ?? "unknown";
  const hour = new Date().getHours();
  const greeting = hour < 6 ? "🌃 Still in the small hours" : "🌅 Dawn has broken";
  return `${greeting}. NightShift processed <strong>${repairs}</strong> repair${repairs !== 1 ? "s" : ""} with <strong>${success}</strong> succeeding. ` +
    `SonarQube gate: <strong>${esc(gate)}</strong>. ` +
    (evidence.publishEnabled && success > 0
      ? `PRs raised for passing fixes &mdash; human review required before merge.`
      : `No PRs published (${!evidence.publishEnabled ? "publish disabled" : "no successful repairs"}).`) +
    ` Day-shift, the codebase is yours. 🤝`;
}
