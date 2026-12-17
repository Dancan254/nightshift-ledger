/**
 * Self-contained HTML dashboard. All untrusted content is escaped and all assets are local.
 */

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function statusBadge(status) {
  const map = {
    success: ["badge-ok", "Success"],
    failed: ["badge-fail", "Failed"],
    timed_out: ["badge-warn", "Timed out"],
    OK: ["badge-ok", "OK"],
    ERROR: ["badge-fail", "ERROR"],
    WARN: ["badge-warn", "WARN"],
    NONE: ["badge-none", "NONE"],
  };
  const [cls, label] = map[status] ?? ["badge-none", esc(status ?? "Unknown")];
  return `<span class="badge ${cls}"><span class="status-dot" aria-hidden="true"></span>${label}</span>`;
}

function checkBadge(value, passLabel = "Passed", failLabel = "Failed") {
  if (value === null || value === undefined) {
    return '<span class="badge badge-none">Not run</span>';
  }
  return value
    ? `<span class="badge badge-ok"><span class="status-dot" aria-hidden="true"></span>${passLabel}</span>`
    : `<span class="badge badge-fail"><span class="status-dot" aria-hidden="true"></span>${failLabel}</span>`;
}

function severityBadge(severity) {
  const value = String(severity ?? "INFO").toUpperCase();
  const cls = ["BLOCKER", "CRITICAL", "MAJOR"].includes(value)
    ? "severity-high"
    : value === "MINOR" ? "severity-low" : "severity-medium";
  return `<span class="severity ${cls}">${esc(value)}</span>`;
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1_000);
  return [h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(" ");
}

function formatTimestamp(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${date.toISOString().slice(0, 10)} · ${date.toISOString().slice(11, 19)} UTC`;
}

function shortComponent(component) {
  const value = String(component ?? "—");
  return value.includes(":") ? value.slice(value.lastIndexOf(":") + 1) : value;
}

function findingLocation(issue) {
  const path = shortComponent(issue.component);
  const fileName = path.split("/").at(-1);
  const directory = path.includes("/") ? path.slice(0, -fileName.length) : "";
  return `<code title="${esc(path)}">${esc(fileName)}</code>
    ${directory ? `<div class="cell-secondary">${esc(directory)}</div>` : ""}
    <div class="cell-secondary">Line ${esc(issue.line ?? "—")}</div>`;
}

function testSummary(output, testsPassed) {
  const passed = String(output ?? "").match(/^# pass (\d+)$/m)?.[1];
  const failed = String(output ?? "").match(/^# fail (\d+)$/m)?.[1];
  if (passed !== undefined && failed !== undefined) return `${passed} passed · ${failed} failed`;
  const maven = [...String(output ?? "").matchAll(/Tests run: (\d+), Failures: (\d+), Errors: (\d+)/g)].at(-1);
  if (maven) return `${maven[1]} tests · ${Number(maven[2]) + Number(maven[3])} failures`;
  const gradle = String(output ?? "").match(/(\d+) tests? completed, (\d+) failed/);
  if (gradle) return `${gradle[1]} tests · ${gradle[2]} failures`;
  return testsPassed ? "Passed" : "Failed";
}

function externalLink(value) {
  try {
    const url = new URL(String(value));
    if (!["https:", "http:"].includes(url.protocol)) return esc(value);
    return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(value)}<span aria-hidden="true"> ↗</span></a>`;
  } catch {
    return esc(value);
  }
}

function workflowStep(number, title, detail, state = "complete") {
  return `<li class="workflow-step ${state}">
    <span class="step-number">${number}</span>
    <div><strong>${title}</strong><span>${detail}</span></div>
  </li>`;
}

export function renderHtml(evidence) {
  const {
    runId, startedAt, endedAt, model, publishEnabled,
    issues = [], skipped = [], receipts = [],
    verifierResult, prLinks = [], crashEvents = [],
    scoutNote, repairNote, verifierNote, reporterHandover,
    isAggregate = false, cycleCount = 0, cycleLinks = [],
  } = evidence;

  const start = new Date(startedAt ?? endedAt ?? Date.now());
  const end = new Date(endedAt ?? Date.now());
  const uptimeMs = end - start;
  const gate = verifierResult?.gateStatus ?? "N/A";
  const passed = verifierResult?.overallPassed ?? false;
  const verifications = verifierResult?.verifications ?? [];
  const successfulRepairs = receipts.filter((receipt) => receipt.status === "success").length;
  const verifiedRepairs = verifications.filter((verification) => verification.passed).length;
  const totalDiffLines = verifications.reduce((total, verification) => total + (verification.diffLines ?? 0), 0);
  const totalFindings = issues.length + skipped.length;
  const allTestsPassed = verifications.length > 0 ? verifications.every((verification) => verification.testsPassed) : null;
  const allDiffsBounded = verifications.length > 0 ? verifications.every((verification) => verification.diffBounded) : null;
  const failedRepairs = receipts.filter((receipt) => receipt.status !== "success");
  const failedVerifications = verifications.filter((verification) => !verification.passed);
  const failures = [
    ...failedRepairs.map((receipt) => `Repair failed for ${receipt.issueKey} (${receipt.rule}): ${receipt.error ?? receipt.status}`),
    ...failedVerifications.map((verification) => `Verification failed for ${verification.issueKey}: ${verification.reason}`),
    ...(verifierResult && !verifierResult.gatePass
      ? [`SonarQube quality gate is ${gate}; publication is blocked until resolved.`]
      : []),
  ];

  const headline = isAggregate
    ? `${cycleCount} cycle${cycleCount === 1 ? "" : "s"} recorded overnight.`
    : successfulRepairs > 0
      ? `${successfulRepairs} repair${successfulRepairs === 1 ? "" : "s"} verified while you slept.`
      : passed ? "Shift complete. The quality gate is green." : "Shift complete. Verification needs attention.";
  const subline = isAggregate
    ? `${formatDuration(uptimeMs)} of unattended maintenance, with the final SonarQube gate at ${gate}.`
    : `${totalFindings} finding${totalFindings === 1 ? "" : "s"} assessed · ${verifiedRepairs} verification${verifiedRepairs === 1 ? "" : "s"} passed · ${formatDuration(uptimeMs)} total runtime`;

  const findingRows = [...issues, ...skipped].length === 0
    ? '<tr><td colspan="4" class="empty">No findings returned by SonarQube.</td></tr>'
    : [...issues, ...skipped].map((issue) => `<tr>
        <td><code class="issue-key issue-id">${esc(issue.key)}</code><div class="cell-secondary">${severityBadge(issue.severity)}</div></td>
        <td><strong class="finding-message">${esc(issue.message)}</strong><div class="cell-secondary"><code>${esc(issue.rule)}</code></div></td>
        <td>${findingLocation(issue)}</td>
        <td>${issue.disposition === "ACTIONABLE"
          ? '<span class="badge badge-ok">Actionable</span>'
          : '<span class="badge badge-none">Skipped · outside allowlist</span>'}</td>
      </tr>`).join("\n");

  const repairCards = receipts.length === 0
    ? '<div class="empty-state"><strong>No repairs attempted</strong><span>No allowlisted findings required a repair in this run.</span></div>'
    : receipts.map((receipt, index) => `<article class="repair-card">
        <div class="repair-index">${String(index + 1).padStart(2, "0")}</div>
        <div class="repair-body">
          <div class="repair-heading">
            <div><code class="issue-key">${esc(receipt.issueKey)}</code><code>${esc(receipt.rule)}</code></div>
            ${statusBadge(receipt.status)}
          </div>
          <div class="file-list">${(receipt.changedFiles ?? []).map((file) => `<code>${esc(file)}</code>`).join("") || "—"}</div>
          <details class="record-details">
            <summary>Repair record <span>${formatDuration(receipt.durationMs)}</span></summary>
            <dl class="compact-meta">
              <div><dt>Session</dt><dd><code>${esc(receipt.sessionId)}</code></dd></div>
              <div><dt>Branch</dt><dd><code>${esc(receipt.branchName)}</code></dd></div>
              <div><dt>Completed</dt><dd>${esc(formatTimestamp(receipt.completedAt))}</dd></div>
            </dl>
          </details>
        </div>
      </article>`).join("\n");

  const verificationCards = verifications.length === 0
    ? '<div class="empty-state"><strong>No per-issue verification</strong><span>The run-level quality gate result is shown above.</span></div>'
    : verifications.map((verification) => `<article class="verification-card ${verification.passed ? "verification-pass" : "verification-fail"}">
        <div class="verification-heading">
          <div><span class="verification-mark" aria-hidden="true">${verification.passed ? "✓" : "!"}</span><code class="issue-key">${esc(verification.issueKey)}</code></div>
          ${checkBadge(verification.passed)}
        </div>
        <div class="verification-stats">
          <div><span>Tests</span><strong>${esc(testSummary(verification.testOutput, verification.testsPassed))}</strong></div>
          <div><span>Diff size</span><strong>${esc(verification.diffLines ?? 0)} lines</strong></div>
          <div><span>Bounds</span><strong>${verification.diffBounded ? "Within limit" : "Limit exceeded"}</strong></div>
        </div>
        <pre class="diff-stat">${esc(verification.diffStat || "No diff summary recorded.")}</pre>
        <details class="record-details">
          <summary>Test evidence <span>${esc(verification.reason ?? "—")}</span></summary>
          <pre class="test-output">${esc(String(verification.testOutput || "No test output recorded.").replace(/[ \t]+$/gm, ""))}</pre>
        </details>
      </article>`).join("\n");

  const gateConditions = (verifierResult?.gateConditions ?? []).length === 0
    ? ""
    : `<details class="record-details gate-details"><summary>Quality gate conditions <span>${verifierResult.gateConditions.length} checks</span></summary>
        <div class="condition-list">${verifierResult.gateConditions.map((condition) => `<div>
          ${statusBadge(condition.status)}<code>${esc(condition.metricKey)}</code>
          <span>${esc(condition.actualValue ?? "—")} / threshold ${esc(condition.errorThreshold ?? "—")}</span>
        </div>`).join("")}</div>
      </details>`;

  const prSection = prLinks.length > 0
    ? `<ul class="link-list">${prLinks.map((url) => `<li>${externalLink(url)}</li>`).join("")}</ul>`
    : `<div class="empty-state compact"><strong>${publishEnabled ? "No pull requests created" : "Publication disabled"}</strong><span>${publishEnabled ? "No eligible repair was published." : "Repairs remain local for human review."}</span></div>`;

  const crashSection = crashEvents.length > 0
    ? `<ol class="event-list">${crashEvents.map((event) => `<li><span class="event-dot"></span><div><strong>${esc(event.kind)}</strong><span>${esc(event.detail)}</span><time>${esc(formatTimestamp(event.at))}</time></div></li>`).join("")}</ol>`
    : '<div class="empty-state compact"><strong>No interruptions</strong><span>No crash or resume events were recorded.</span></div>';

  const cycleSection = !isAggregate
    ? ""
    : `<section class="panel" id="cycles">
        <div class="section-heading"><div><p class="eyebrow">UNATTENDED EXECUTION</p><h2>Shift Cycles</h2></div><span class="section-count">${cycleCount} cycles</span></div>
        <details class="record-details"><summary>Cycle evidence paths <span>${cycleLinks.length} reports</span></summary>
          <ol class="cycle-list">${cycleLinks.map((path) => `<li><code>${esc(path)}</code></li>`).join("")}</ol>
        </details>
      </section>`;

  const agentNotes = [
    ["01", "Scout", scoutNote],
    ["02", "Repair Lead", repairNote],
    ["03", "Verifier", verifierNote],
  ].filter((note) => note[2]);
  const agentNotesHtml = agentNotes.length > 0
    ? `<div class="notes-grid">${agentNotes.map(([number, role, note]) => `<article class="note-card"><span>${number}</span><h3>${role}</h3><p>${esc(note)}</p></article>`).join("")}</div>`
    : '<div class="empty-state"><strong>No agent notes</strong><span>No model-generated narration was recorded.</span></div>';

  const handoverHtml = reporterHandover ? esc(reporterHandover) : buildHandoverHtml(evidence);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>NightShift Ledger — ${esc(runId)}</title>
<style>
:root {
  --bg: #080b12;
  --surface: #101622;
  --surface-raised: #151d2b;
  --surface-soft: #0c111b;
  --border: #243044;
  --border-bright: #35445d;
  --text: #edf2f8;
  --muted: #93a2b8;
  --faint: #68778d;
  --accent: #a6b8ff;
  --accent-strong: #c4ceff;
  --ok: #71dbb1;
  --ok-bg: #102a25;
  --fail: #ff8f96;
  --fail-bg: #311a22;
  --warn: #e9c578;
  --warn-bg: #2b2519;
  --code-bg: #0a0f18;
  --mono: "SFMono-Regular", Consolas, "Liberation Mono", monospace;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 96px; }
body {
  margin: 0;
  background:
    radial-gradient(circle at 88% 0%, rgba(106, 123, 207, .13), transparent 32rem),
    radial-gradient(circle at 0% 32%, rgba(61, 153, 135, .06), transparent 28rem),
    var(--bg);
  color: var(--text);
  font-family: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 15px;
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
a { color: var(--accent); text-decoration: none; overflow-wrap: anywhere; }
a:hover { color: var(--accent-strong); text-decoration: underline; }
a:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 4px; }
code { font-family: var(--mono); font-size: .82em; overflow-wrap: anywhere; }
p, h1, h2, h3 { margin-top: 0; }
.skip-link { position: fixed; left: 1rem; top: -5rem; z-index: 20; padding: .6rem 1rem; background: var(--text); color: var(--bg); border-radius: 6px; }
.skip-link:focus { top: 1rem; }
.topbar { position: sticky; top: 0; z-index: 10; border-bottom: 1px solid rgba(53, 68, 93, .75); background: rgba(8, 11, 18, .88); backdrop-filter: blur(18px); }
.topbar-inner { max-width: 1440px; margin: auto; min-height: 72px; padding: 0 40px; display: flex; align-items: center; justify-content: space-between; gap: 2rem; }
.brand { display: flex; align-items: center; gap: 12px; font-size: 14px; font-weight: 750; letter-spacing: .02em; }
.brand-mark { display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid var(--border-bright); border-radius: 10px; background: var(--surface-raised); color: var(--accent); }
.brand-mark svg { width: 19px; height: 19px; }
.brand small { display: block; color: var(--faint); font-family: var(--mono); font-size: 9px; font-weight: 500; letter-spacing: .19em; }
.nav { display: flex; gap: 26px; color: var(--muted); font-size: 12px; font-weight: 600; }
.nav a { color: inherit; }
.nav a:hover { color: var(--text); text-decoration: none; }
.page { max-width: 1440px; margin: auto; padding: 42px 40px 28px; }
.hero { position: relative; overflow: hidden; display: grid; grid-template-columns: 1fr auto; gap: 40px; align-items: center; min-height: 250px; padding: 42px 44px; border: 1px solid var(--border-bright); border-radius: 18px; background: linear-gradient(115deg, rgba(21, 29, 43, .98), rgba(13, 20, 31, .96)); box-shadow: 0 24px 80px rgba(0, 0, 0, .22); }
.hero::after { content: ""; position: absolute; width: 320px; height: 320px; right: -110px; top: -160px; border: 1px solid rgba(166, 184, 255, .15); border-radius: 50%; box-shadow: 0 0 0 44px rgba(166, 184, 255, .025), 0 0 0 88px rgba(166, 184, 255, .02); pointer-events: none; }
.hero.status-pass { border-color: rgba(113, 219, 177, .28); }
.hero.status-fail { border-color: rgba(255, 143, 150, .4); }
.eyebrow { margin-bottom: 10px; color: var(--accent); font-family: var(--mono); font-size: 10px; font-weight: 700; letter-spacing: .17em; text-transform: uppercase; }
.hero h1 { max-width: 820px; margin-bottom: 16px; font-size: clamp(30px, 4vw, 50px); font-weight: 680; line-height: 1.12; letter-spacing: -.045em; }
.hero-subline { max-width: 720px; margin: 0; color: var(--muted); font-size: 15px; }
.hero-status { display: inline-flex; align-items: center; gap: 8px; margin-bottom: 20px; color: var(--ok); font-family: var(--mono); font-size: 11px; text-transform: uppercase; letter-spacing: .1em; }
.status-fail .hero-status { color: var(--fail); }
.live-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; box-shadow: 0 0 0 5px rgba(113, 219, 177, .08); }
.gate-score { position: relative; z-index: 1; min-width: 170px; padding: 24px; border-left: 1px solid var(--border-bright); text-align: right; }
.gate-score span, .gate-score small { display: block; color: var(--muted); font-family: var(--mono); font-size: 9px; letter-spacing: .13em; text-transform: uppercase; }
.gate-score strong { display: block; margin: 4px 0; color: var(--ok); font-family: var(--mono); font-size: 44px; line-height: 1.2; letter-spacing: -.05em; }
.status-fail .gate-score strong { color: var(--fail); }
.metrics { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 18px 0 34px; }
.metric { position: relative; padding: 20px 22px; border: 1px solid var(--border); border-radius: 12px; background: rgba(16, 22, 34, .82); }
.metric-label { display: flex; align-items: center; justify-content: space-between; color: var(--muted); font-size: 11px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; }
.metric-label span { color: var(--faint); font-family: var(--mono); font-size: 10px; }
.metric-value { display: block; margin-top: 7px; font-family: var(--mono); font-size: 30px; font-weight: 650; line-height: 1.2; letter-spacing: -.04em; }
.metric-detail { display: block; margin-top: 5px; color: var(--faint); font-size: 11px; }
.layout { display: grid; grid-template-columns: 270px minmax(0, 1fr); gap: 24px; align-items: start; }
.sidebar { position: sticky; top: 96px; display: grid; gap: 18px; }
.content { min-width: 0; display: grid; gap: 20px; }
.panel { min-width: 0; padding: 26px; border: 1px solid var(--border); border-radius: 14px; background: rgba(16, 22, 34, .88); }
.sidebar .panel { padding: 22px; }
.panel-title { margin-bottom: 18px; font-size: 13px; letter-spacing: -.01em; }
.section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; margin-bottom: 22px; padding-bottom: 18px; border-bottom: 1px solid var(--border); }
.section-heading .eyebrow { margin-bottom: 4px; }
.section-heading h2 { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -.025em; }
.section-count { flex: none; color: var(--muted); font-family: var(--mono); font-size: 11px; }
.meta-list { margin: 0; }
.meta-list > div { padding: 12px 0; border-top: 1px solid var(--border); }
.meta-list > div:first-child { padding-top: 0; border-top: 0; }
.meta-list dt { margin-bottom: 4px; color: var(--faint); font-size: 9px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.meta-list dd { margin: 0; color: var(--text); font-size: 12px; overflow-wrap: anywhere; }
.meta-list code { color: var(--accent-strong); }
.run-id { font-size: 11px; }
.workflow { margin: 0; padding: 0; list-style: none; }
.workflow-step { position: relative; display: flex; gap: 12px; min-height: 60px; }
.workflow-step:not(:last-child)::before { content: ""; position: absolute; top: 26px; bottom: 0; left: 11px; width: 1px; background: var(--border-bright); }
.step-number { position: relative; z-index: 1; display: grid; place-items: center; flex: none; width: 24px; height: 24px; border: 1px solid rgba(113, 219, 177, .35); border-radius: 50%; background: var(--ok-bg); color: var(--ok); font-family: var(--mono); font-size: 9px; }
.workflow-step.review .step-number { border-color: rgba(255, 143, 150, .4); background: var(--fail-bg); color: var(--fail); }
.workflow-step.neutral .step-number { border-color: var(--border-bright); background: var(--surface); color: var(--muted); }
.workflow-step strong { display: block; font-size: 12px; font-weight: 650; }
.workflow-step div > span { display: block; color: var(--faint); font-size: 10px; line-height: 1.5; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; text-align: left; }
th { padding: 0 12px 12px; color: var(--faint); font-size: 9px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; white-space: nowrap; }
th:first-child, td:first-child { padding-left: 0; }
th:last-child, td:last-child { padding-right: 0; }
td { padding: 16px 12px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12px; vertical-align: top; }
td > code { color: var(--accent-strong); }
.finding-message { display: block; min-width: 210px; color: var(--text); font-size: 12px; font-weight: 550; line-height: 1.5; }
.cell-secondary { margin-top: 7px; color: var(--faint); font-size: 10px; }
.badge { display: inline-flex; align-items: center; gap: 6px; width: fit-content; padding: 3px 8px; border: 1px solid var(--border); border-radius: 999px; color: var(--muted); background: var(--surface-soft); font-family: var(--mono); font-size: 9px; font-weight: 650; line-height: 1.5; white-space: nowrap; text-transform: uppercase; letter-spacing: .04em; }
.status-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.badge-ok { border-color: rgba(113, 219, 177, .2); background: var(--ok-bg); color: var(--ok); }
.badge-fail { border-color: rgba(255, 143, 150, .25); background: var(--fail-bg); color: var(--fail); }
.badge-warn { border-color: rgba(233, 197, 120, .25); background: var(--warn-bg); color: var(--warn); }
.badge-none { color: var(--muted); }
.severity { font-family: var(--mono); font-size: 8px; font-weight: 700; letter-spacing: .08em; }
.severity-high { color: var(--fail); }
.severity-medium { color: var(--warn); }
.severity-low { color: var(--muted); }
.repair-list, .verification-list { display: grid; gap: 12px; }
.repair-card { display: grid; grid-template-columns: 42px minmax(0, 1fr); border: 1px solid var(--border); border-radius: 10px; background: var(--surface-soft); }
.repair-index { padding-top: 17px; border-right: 1px solid var(--border); color: var(--faint); font-family: var(--mono); font-size: 10px; text-align: center; }
.repair-body { min-width: 0; padding: 15px 17px 0; }
.repair-heading, .verification-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.repair-heading > div { display: flex; flex-wrap: wrap; gap: 12px; }
.issue-key { color: var(--accent-strong); font-size: 11px; font-weight: 700; }
.issue-id { white-space: nowrap; }
.repair-heading code:not(.issue-key) { color: var(--muted); }
.file-list { margin: 12px 0 14px; color: var(--muted); }
.file-list code { display: block; width: fit-content; padding: 3px 7px; border-radius: 4px; background: var(--code-bg); }
.record-details { border-top: 1px solid var(--border); }
.record-details summary { display: flex; justify-content: space-between; gap: 16px; padding: 11px 0; color: var(--muted); cursor: pointer; font-size: 10px; font-weight: 600; list-style: none; }
.record-details summary::-webkit-details-marker { display: none; }
.record-details summary::before { content: "+"; color: var(--accent); font-family: var(--mono); }
.record-details[open] summary::before { content: "−"; }
.record-details summary span { margin-left: auto; color: var(--faint); font-family: var(--mono); font-weight: 400; }
.compact-meta { margin: 0; padding: 0 0 14px; }
.compact-meta > div { display: grid; grid-template-columns: 80px minmax(0, 1fr); gap: 12px; padding: 5px 0; font-size: 10px; }
.compact-meta dt { color: var(--faint); }
.compact-meta dd { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
.verification-card { padding: 17px 18px 0; border: 1px solid var(--border); border-left: 2px solid var(--ok); border-radius: 10px; background: var(--surface-soft); }
.verification-card.verification-fail { border-left-color: var(--fail); }
.verification-heading > div { display: flex; align-items: center; gap: 10px; }
.verification-mark { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: var(--ok-bg); color: var(--ok); font-family: var(--mono); font-size: 12px; }
.verification-fail .verification-mark { background: var(--fail-bg); color: var(--fail); }
.verification-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin: 16px 0; }
.verification-stats > div { padding: 10px 12px; border: 1px solid var(--border); border-radius: 7px; }
.verification-stats span { display: block; color: var(--faint); font-size: 9px; text-transform: uppercase; letter-spacing: .08em; }
.verification-stats strong { display: block; margin-top: 2px; font-size: 11px; font-weight: 600; }
pre { margin: 0; font-family: var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.diff-stat { margin-bottom: 14px; padding: 10px 12px; border-radius: 6px; background: var(--code-bg); color: var(--muted); font-size: 10px; line-height: 1.6; }
.test-output { max-height: 360px; overflow: auto; margin-bottom: 16px; padding: 14px; border: 1px solid var(--border); border-radius: 6px; background: var(--code-bg); color: var(--muted); font-size: 10px; }
.gate-details { margin-top: 16px; }
.condition-list { padding-bottom: 12px; }
.condition-list > div { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; padding: 9px 0; border-top: 1px solid var(--border); color: var(--muted); font-size: 10px; }
.activity-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.activity-grid .panel { min-width: 0; }
.empty-state { display: flex; flex-direction: column; align-items: flex-start; padding: 24px; border: 1px dashed var(--border-bright); border-radius: 9px; background: var(--surface-soft); }
.empty-state strong { color: var(--text); font-size: 12px; font-weight: 600; }
.empty-state span { margin-top: 3px; color: var(--faint); font-size: 11px; }
.empty-state.compact { padding: 14px; }
.empty { padding: 24px 0; color: var(--faint); font-style: italic; }
.link-list, .event-list { margin: 0; padding: 0; list-style: none; }
.link-list li { padding: 9px 0; border-top: 1px solid var(--border); font-size: 11px; }
.link-list li:first-child { border-top: 0; }
.event-list li { display: flex; gap: 12px; padding: 10px 0; }
.event-dot { flex: none; width: 7px; height: 7px; margin-top: 7px; border-radius: 50%; background: var(--accent); }
.event-list strong, .event-list span, .event-list time { display: block; }
.event-list strong { font-size: 12px; }
.event-list span, .event-list time { color: var(--muted); font-size: 10px; }
.event-list time { margin-top: 3px; color: var(--faint); }
.cycle-list { max-height: 300px; overflow: auto; margin: 0 0 14px; padding-left: 22px; color: var(--faint); }
.cycle-list li { padding: 5px 0 5px 5px; color: var(--muted); font-size: 10px; }
.advisory { margin-bottom: 16px; padding: 10px 13px; border: 1px solid rgba(233, 197, 120, .2); border-radius: 7px; background: rgba(43, 37, 25, .55); color: var(--warn); font-size: 10px; }
.notes-grid { display: grid; gap: 12px; }
.note-card { position: relative; padding: 16px 18px 16px 48px; border: 1px solid var(--border); border-radius: 9px; background: var(--surface-soft); }
.note-card > span { position: absolute; left: 17px; top: 16px; color: var(--faint); font-family: var(--mono); font-size: 10px; }
.note-card h3 { margin-bottom: 5px; font-size: 12px; }
.note-card p { margin: 0; color: var(--muted); font-size: 11px; line-height: 1.7; }
.handover { border-color: rgba(166, 184, 255, .28); background: linear-gradient(120deg, rgba(35, 42, 70, .52), rgba(16, 22, 34, .9)); }
.handover blockquote { margin: 0; color: var(--text); font-size: 14px; line-height: 1.8; }
footer { display: flex; justify-content: space-between; gap: 20px; margin-top: 28px; padding-top: 18px; border-top: 1px solid var(--border); color: var(--faint); font-family: var(--mono); font-size: 9px; }
@media (max-width: 1050px) {
  .layout { grid-template-columns: 1fr; }
  .sidebar { position: static; grid-template-columns: 1fr 1fr; }
  .nav { display: none; }
}
@media (max-width: 720px) {
  .topbar-inner { min-height: 62px; padding: 0 18px; }
  .page { padding: 22px 16px; }
  .hero { grid-template-columns: 1fr; gap: 24px; min-height: 0; padding: 28px 24px; }
  .hero h1 { font-size: 32px; }
  .gate-score { min-width: 0; padding: 16px 0 0; border-top: 1px solid var(--border); border-left: 0; text-align: left; }
  .gate-score strong { font-size: 34px; }
  .metrics { grid-template-columns: 1fr 1fr; }
  .metric { padding: 16px; }
  .metric-value { font-size: 25px; }
  .sidebar, .activity-grid { grid-template-columns: 1fr; }
  .panel { padding: 20px; }
  .verification-stats { grid-template-columns: 1fr; gap: 7px; }
  .repair-card { grid-template-columns: 32px minmax(0, 1fr); }
  .repair-body { padding-right: 12px; padding-left: 12px; }
  .repair-heading { align-items: flex-start; }
  .condition-list > div { grid-template-columns: 1fr; }
  footer { flex-direction: column; gap: 6px; }
}
@media print {
  :root { --bg: #fff; --surface: #fff; --surface-raised: #fff; --surface-soft: #fff; --text: #172033; --muted: #445168; --faint: #59667a; --border: #d8deea; --border-bright: #bcc6d6; --accent: #354a91; --accent-strong: #293e82; --code-bg: #f3f5f8; }
  body { background: #fff; }
  .topbar, .skip-link { display: none; }
  .page { max-width: none; padding: 0; }
  .layout { grid-template-columns: 220px 1fr; }
  .sidebar { position: static; }
  .panel, .hero, .metric { break-inside: avoid; box-shadow: none; }
  details { display: none; }
}
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
</style>
</head>
<body>
<a class="skip-link" href="#main">Skip to report</a>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m16.5 3 .6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4Z" fill="currentColor"/></svg></span>
      <div>NightShift Ledger<small>AUTONOMOUS MAINTENANCE</small></div>
    </div>
    <nav class="nav" aria-label="Report sections"><a href="#findings">Findings</a><a href="#repairs">Repairs</a><a href="#verification">Verification</a><a href="#handover">Handover</a></nav>
  </div>
</header>
<main class="page" id="main">
  <section class="hero ${passed ? "status-pass" : "status-fail"}" aria-labelledby="report-title">
    <div>
      <div class="hero-status"><span class="live-dot"></span>${passed ? "All verification gates passed" : "Verification blocked"}</div>
      <p class="eyebrow">MORNING REPORT / ${isAggregate ? "FULL SHIFT" : "SINGLE RUN"}</p>
      <h1 id="report-title">${esc(headline)}</h1>
      <p class="hero-subline">${esc(subline)}</p>
    </div>
    <div class="gate-score"><span>SonarQube gate</span><strong>${esc(gate)}</strong><small>Deterministic result</small></div>
  </section>

  <section class="metrics" aria-label="Run summary">
    <div class="metric"><div class="metric-label">Findings<span>01</span></div><strong class="metric-value">${totalFindings}</strong><span class="metric-detail">${issues.length} actionable · ${skipped.length} skipped</span></div>
    <div class="metric"><div class="metric-label">Repairs<span>02</span></div><strong class="metric-value">${successfulRepairs}<small> / ${receipts.length}</small></strong><span class="metric-detail">Successful / attempted</span></div>
    <div class="metric"><div class="metric-label">Verified<span>03</span></div><strong class="metric-value">${verifiedRepairs}<small> / ${verifications.length}</small></strong><span class="metric-detail">Tests and bounded diffs</span></div>
    <div class="metric"><div class="metric-label">${isAggregate ? "Cycles" : "Diff size"}<span>04</span></div><strong class="metric-value">${isAggregate ? cycleCount : totalDiffLines}</strong><span class="metric-detail">${isAggregate ? `${formatDuration(uptimeMs)} total uptime` : "Changed lines across repairs"}</span></div>
  </section>

  <div class="layout">
    <aside class="sidebar" aria-label="Run details">
      <section class="panel">
        <h2 class="panel-title">Run Metadata</h2>
        <dl class="meta-list">
          <div><dt>Run ID</dt><dd class="run-id"><code>${esc(runId)}</code></dd></div>
          <div><dt>Started</dt><dd><time datetime="${esc(startedAt)}">${esc(formatTimestamp(startedAt))}</time></dd></div>
          <div><dt>Ended</dt><dd><time datetime="${esc(endedAt)}">${esc(formatTimestamp(endedAt))}</time></dd></div>
          <div><dt>Uptime</dt><dd>${formatDuration(uptimeMs)}</dd></div>
          <div><dt>Model</dt><dd><code>${esc(model)}</code></dd></div>
          <div><dt>Publication</dt><dd>${publishEnabled ? '<span class="badge badge-ok"><span class="status-dot" aria-hidden="true"></span>Enabled</span>' : '<span class="badge badge-none">Disabled</span>'}</dd></div>
        </dl>
      </section>
      <section class="panel">
        <h2 class="panel-title">Execution Graph</h2>
        <ol class="workflow">
          ${workflowStep("01", "Scout", `${totalFindings} findings assessed`)}
          ${workflowStep("02", "Repair Lead", `${successfulRepairs} / ${receipts.length} repairs succeeded`, failedRepairs.length > 0 ? "review" : receipts.length === 0 ? "neutral" : "complete")}
          ${workflowStep("03", "Verifier", `${verifiedRepairs} / ${verifications.length} passed · gate ${esc(gate)}`, passed ? "complete" : "review")}
          ${workflowStep("04", "Reporter", "Evidence and handover saved")}
        </ol>
      </section>
    </aside>

    <div class="content">
      <section class="panel" id="findings">
        <div class="section-heading"><div><p class="eyebrow">SONARQUBE SCAN</p><h2>SonarQube Issues</h2></div><span class="section-count">${totalFindings} total</span></div>
        <div class="table-wrap"><table><thead><tr><th>Issue</th><th>Finding</th><th>Location</th><th>Decision</th></tr></thead><tbody>${findingRows}</tbody></table></div>
      </section>

      <section class="panel" id="repairs">
        <div class="section-heading"><div><p class="eyebrow">ISOLATED TIRION WORKTREES</p><h2>Repairs</h2></div><span class="section-count">${successfulRepairs} / ${receipts.length} succeeded</span></div>
        <div class="repair-list">${repairCards}</div>
      </section>

      <section class="panel" id="verification">
        <div class="section-heading"><div><p class="eyebrow">INDEPENDENT VERIFICATION</p><h2>Verification</h2></div>${statusBadge(gate)}</div>
        <div class="verification-stats">
          <div><span>SonarQube gate</span><strong>${esc(gate)}</strong></div>
          <div><span>All tests</span><strong>${allTestsPassed === null ? "Not run" : allTestsPassed ? "Passed" : "Failed"}</strong></div>
          <div><span>Diff bounds</span><strong>${allDiffsBounded === null ? "Not run" : allDiffsBounded ? "Within limits" : "Limit exceeded"}</strong></div>
        </div>
        <div class="verification-list">${verificationCards}</div>
${gateConditions}
      </section>

${cycleSection}

      <div class="activity-grid">
        <section class="panel" id="pull-requests"><div class="section-heading"><div><p class="eyebrow">HUMAN REVIEW</p><h2>Pull Requests</h2></div></div>${prSection}</section>
        <section class="panel" id="recovery"><div class="section-heading"><div><p class="eyebrow">DURABLE EXECUTION</p><h2>Crash / Resume Events</h2></div></div>${crashSection}</section>
      </div>

      <section class="panel" id="failures">
        <div class="section-heading"><div><p class="eyebrow">DAY-SHIFT TRIAGE</p><h2>Failures Needing Human Attention</h2></div><span class="section-count">${failures.length} open</span></div>
        ${failures.length > 0 ? `<ul class="link-list">${failures.map((failure) => `<li>${statusBadge("failed")} ${esc(failure)}</li>`).join("")}</ul>` : '<div class="empty-state compact"><strong>No failures requiring attention</strong><span>All recorded checks passed.</span></div>'}
      </section>

      <section class="panel" id="agent-notes">
        <div class="section-heading"><div><p class="eyebrow">OMEGA AGENT NARRATION</p><h2>Agent Notes</h2></div><span class="section-count">Advisory only</span></div>
        <div class="advisory"><strong>Model-generated notes.</strong> Counts, statuses, and file names above come from deterministic tool output and remain authoritative.</div>
        ${agentNotesHtml}
      </section>

      <section class="panel handover" id="handover">
        <div class="section-heading"><div><p class="eyebrow">READY FOR DAY SHIFT</p><h2>Night-Shift Handover</h2></div><span class="section-count">${esc(formatTimestamp(endedAt))}</span></div>
        <blockquote>${handoverHtml}</blockquote>
      </section>
    </div>
  </div>

  <footer><span>GENERATED FROM ACTUAL RUN EVIDENCE</span><code>${esc(runId)}</code></footer>
</main>
</body>
</html>`;
}

function buildHandoverHtml(evidence) {
  const repairs = (evidence.receipts ?? []).length;
  const success = (evidence.receipts ?? []).filter((receipt) => receipt.status === "success").length;
  const gate = evidence.verifierResult?.gateStatus ?? "unknown";
  const hour = new Date().getHours();
  const greeting = hour < 6 ? "Still in the small hours" : "Dawn has broken";
  return `${greeting}. NightShift processed <strong>${repairs}</strong> repair${repairs !== 1 ? "s" : ""} with <strong>${success}</strong> succeeding. ` +
    `SonarQube gate: <strong>${esc(gate)}</strong>. ` +
    (evidence.publishEnabled && success > 0
      ? "PRs raised for passing fixes; human review is required before merge."
      : `No PRs published (${!evidence.publishEnabled ? "publish disabled" : "no successful repairs"}).`) +
    " Day-shift, the codebase is yours.";
}
