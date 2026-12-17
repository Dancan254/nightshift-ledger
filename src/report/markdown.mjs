/**
 * src/report/markdown.mjs — Markdown morning report template.
 * Generated from actual run evidence. Escapes untrusted content.
 * Includes agent narration notes when present.
 */

/** HTML/Markdown special-char escaper. */
function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/`/g, "&#96;");
}

/**
 * Render the morning report as a Markdown string.
 * @param {object} evidence - aggregated run evidence
 * @returns {string}
 */
export function renderMarkdown(evidence) {
  const {
    runId, startedAt, endedAt, model, publishEnabled,
    issues = [], skipped = [], receipts = [],
    verifierResult, prLinks = [], crashEvents = [],
    reportPaths = [],
    scoutNote, repairNote, verifierNote, reporterHandover,
  } = evidence;

  const start = new Date(startedAt ?? endedAt ?? Date.now());
  const end   = new Date(endedAt ?? Date.now());
  const uptimeMs = end - start;
  const uptimeStr = formatDuration(uptimeMs);

  const successRepairs      = receipts.filter((r) => r.status === "success");
  const failedRepairs       = receipts.filter((r) => r.status !== "success");
  const failedVerifications = (verifierResult?.verifications ?? []).filter((v) => !v.passed);
  const gate = verifierResult?.gateStatus ?? "N/A";

  const lines = [
    `# 🌙 NightShift Ledger — Morning Report`,
    ``,
    `> Run ID: \`${esc(runId)}\`  |  Model: \`${esc(model)}\`  |  Uptime: ${uptimeStr}`,
    ``,
    `---`,
    ``,
    `## 1. Run Metadata`,
    ``,
    `| Field | Value |`,
    `|---|---|`,
    `| Run ID | \`${esc(runId)}\` |`,
    `| Started | ${esc(startedAt)} |`,
    `| Ended | ${esc(endedAt)} |`,
    `| Uptime | ${uptimeStr} |`,
    `| Model | \`${esc(model)}\` |`,
    `| Publish | ${publishEnabled ? "✅ enabled" : "❌ disabled"} |`,
    ``,
    `---`,
    ``,
    `## 2. SonarQube Issues`,
    ``,
    `| Total found | Actionable | Skipped |`,
    `|---|---|---|`,
    `| ${issues.length + skipped.length} | ${issues.length} | ${skipped.length} |`,
    ``,
    ...(issues.length > 0
      ? [`**Actionable issues:**`, ``, ...issues.map((i) => `- \`${esc(i.rule)}\` — ${esc(i.message)} (\`${esc(i.component)}:${esc(i.line)}\`)`), ``]
      : [`*No actionable issues found.*`, ``]),
    `---`,
    ``,
    `## 3. Repairs`,
    ``,
    `| Issue | Rule | Status | Session | Files |`,
    `|---|---|---|---|---|`,
    ...(receipts.length === 0
      ? [`| — | — | — | — | — |`]
      : receipts.map((r) =>
          `| \`${esc(r.issueKey)}\` | \`${esc(r.rule)}\` | ${statusEmoji(r.status)} ${esc(r.status)} | \`${esc(r.sessionId)}\` | ${(r.changedFiles ?? []).map(esc).join(", ") || "—"} |`
        )),
    ``,
    `---`,
    ``,
    `## 4. Verification`,
    ``,
    `| Check | Result |`,
    `|---|---|`,
    `| SonarQube gate | ${gateEmoji(gate)} **${esc(gate)}** |`,
    `| All tests passed | ${verifierResult?.verifications?.every((v) => v.testsPassed) ? "✅" : "❌"} |`,
    `| Diffs bounded | ${verifierResult?.verifications?.every((v) => v.diffBounded) ? "✅" : "❌"} |`,
    `| Overall | ${verifierResult?.overallPassed ? "✅ PASSED" : "❌ BLOCKED"} |`,
    ``,
    ...(verifierResult?.verifications?.length > 0
      ? [
          `**Per-issue verification:**`,
          ``,
          ...verifierResult.verifications.map((v) =>
            `- \`${esc(v.issueKey)}\`: ${v.passed ? "✅" : "❌"} — ${esc(v.reason)} (diff: ${v.diffLines ?? 0} lines, tests: ${v.testsPassed ? "pass" : "fail"})`
          ),
          ``,
        ]
      : []),
    `---`,
    ``,
    `## 5. Pull Requests`,
    ``,
    ...(prLinks.length > 0
      ? prLinks.map((url) => `- ${esc(url)}`)
      : [`*${publishEnabled ? "No PRs created." : "Publication disabled (NIGHTSHIFT_PUBLISH not set)."}*`]),
    ``,
    `---`,
    ``,
    `## 6. Crash / Resume Events`,
    ``,
    ...(crashEvents.length > 0
      ? crashEvents.map((e) => `- **${esc(e.kind)}** at ${esc(e.at)}: ${esc(e.detail)}`)
      : [`*No crash/resume events.*`]),
    ``,
    `---`,
    ``,
    `## 7. Failures Needing Human Attention`,
    ``,
    ...(failedRepairs.length > 0 || failedVerifications.length > 0 || (verifierResult && !verifierResult.overallPassed)
      ? [
          ...(failedRepairs.map((r) =>
            `- ⚠️ Repair failed for \`${esc(r.issueKey)}\` (\`${esc(r.rule)}\`): ${esc(r.error ?? r.status)}`
          )),
          ...(failedVerifications.map((v) =>
            `- ⚠️ Verification failed for \`${esc(v.issueKey)}\`: ${esc(v.reason)}`
          )),
          ...(!verifierResult?.gatePass
            ? [`- 🚨 SonarQube quality gate is **${esc(gate)}** — publication blocked until resolved.`]
            : []),
        ]
      : [`*No failures requiring attention.*`]),
    ``,
    `---`,
    ``,
    `## 8. Agent Notes`,
    ``,
    `> ⚠️ **These notes are model-generated and advisory.** Counts, statuses, and file names in`,
    `> Sections 1–7 above are authoritative; they come from deterministic tool output.`,
    ``,
    ...(scoutNote    ? [`**Scout:** ${esc(scoutNote)}`, ``]    : []),
    ...(repairNote   ? [`**Repair Lead:** ${esc(repairNote)}`, ``]  : []),
    ...(verifierNote ? [`**Verifier:** ${esc(verifierNote)}`, ``] : []),
    ...((!scoutNote && !repairNote && !verifierNote) ? [`*No agent notes.*`, ``] : []),
    `---`,
    ``,
    `## 9. Night-Shift Handover`,
    ``,
    reporterHandover ? esc(reporterHandover) : buildHandover(evidence),
    ``,
    `---`,
    ``,
    `*Report generated by NightShift Ledger from actual run evidence.*`,
    `*Run ID: ${esc(runId)}*`,
  ];

  return lines.join("\n");
}

function formatDuration(ms) {
  if (ms < 0) return "0s";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1_000);
  return [h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(" ");
}

function statusEmoji(status) {
  return { success: "✅", failed: "❌", timed_out: "⏱️" }[status] ?? "❓";
}

function gateEmoji(status) {
  return { OK: "✅", ERROR: "🚨", WARN: "⚠️", NONE: "❓" }[status] ?? "❓";
}

/** Fallback handover when no Reporter agent note is available. */
function buildHandover(evidence) {
  const repairs = (evidence.receipts ?? []).length;
  const success = (evidence.receipts ?? []).filter((r) => r.status === "success").length;
  const gate = evidence.verifierResult?.gateStatus ?? "unknown";
  const hour = new Date().getHours();
  const greeting = hour < 6 ? "🌃 Still in the small hours" : "🌅 Dawn has broken";

  return `${greeting}. NightShift processed **${repairs}** repair${repairs !== 1 ? "s" : ""} with **${success}** succeeding. ` +
    `SonarQube gate is **${gate}**. ` +
    (evidence.publishEnabled && success > 0
      ? `PRs raised for passing fixes — human review required before merge.`
      : `No PRs published (${!evidence.publishEnabled ? "publish disabled" : "no successful repairs"}).`) +
    ` Day-shift, the codebase is yours. 🤝`;
}
