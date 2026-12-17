/**
 * src/agents/reporter.mjs — Reporter agent tool.
 * Aggregates all run evidence and writes HTML + Markdown morning reports.
 *
 * Reports are written to runs/<runId>/ (not a timestamp-derived directory).
 * This ensures each cycle's evidence is never overwritten by another cycle.
 *
 * sanitizeEvidence redacts actual secrets (tokens, passwords, authorization, credentials,
 * api keys) while preserving issueKey, idempotencyKey, and other non-secret identifier fields.
 */
import { tool } from "@future-agi/omega-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config.mjs";
import { writeCheckpoint } from "../checkpoint.mjs";
import { renderMarkdown } from "../report/markdown.mjs";
import { renderHtml } from "../report/html.mjs";

/**
 * Omega tool definition for the Report step.
 * Input:  { runId, startedAt, issues, receipts, verifierResult, prLinks?, crashEvents?,
 *           scoutNote?, repairNote?, verifierNote?, reporterHandover? }
 * Output: { reportPaths: string[], summary: string }
 */
export const reportTool = tool({
  name: "report_step",
  description: "Generate Markdown and HTML morning reports from verified run evidence.",
  inputSchema: { type: "object", additionalProperties: true },
  execute: async (input) => {
    return generateReport(input);
  },
});

/**
 * Core report generation logic, extracted for testability.
 * @param {object} evidence
 * @returns {Promise<{reportPaths: string[], summary: string}>}
 */
export async function generateReport(evidence) {
  const config = loadConfig();
  const { runId } = evidence;
  const endedAt = new Date().toISOString();

  const reportEvidence = {
    ...evidence,
    endedAt,
    model: config.model,
    publishEnabled: config.publish,
  };

  // Write to runs/<runId>/ — never to a timestamp-derived directory
  // This ensures each cycle's evidence is isolated and never overwritten
  if (!runId) throw new Error("generateReport: runId is required");
  const outDir = join(config.runsDir, runId);
  mkdirSync(outDir, { recursive: true });

  const md = renderMarkdown(reportEvidence);
  const html = renderHtml(reportEvidence);

  const mdPath = join(outDir, "report.md");
  const htmlPath = join(outDir, "report.html");
  const evidencePath = join(outDir, "evidence.json");

  // Write evidence (strip token/secret values, preserve identifier keys)
  writeCheckpoint(evidencePath, sanitizeEvidence(reportEvidence));

  // Await all file writes (not deferred)
  writeFileSync(mdPath, md);
  writeFileSync(htmlPath, html);

  const summary = buildSummary(reportEvidence);

  return {
    runId,
    reportPaths: [mdPath, htmlPath, evidencePath],
    outDir,
    summary,
    endedAt,
  };
}

function buildSummary(e) {
  const issues = (e.issues ?? []).length;
  const repairs = (e.receipts ?? []).length;
  const passed = (e.receipts ?? []).filter((r) => r.status === "success").length;
  const gate = e.verifierResult?.gateStatus ?? "NONE";
  return `NightShift run ${e.runId}: ${issues} issues found, ${repairs} repairs attempted, ${passed} succeeded. SonarQube gate: ${gate}.`;
}

/**
 * Redact actual credential/secret values from evidence before persisting.
 * Preserves issueKey, idempotencyKey, outputKey, and other non-secret identifier fields.
 *
 * Redacted patterns: token, secret, password, credential, authorization, api key variants
 * NOT redacted: issueKey, idempotencyKey, branchName, component, worktreePath, etc.
 */
export function sanitizeEvidence(e) {
  // Matches actual credential field names; does NOT match issueKey, idempotencyKey
  const BLOCKLIST = /token|secret|password|credential|authorization|api[_.-]?key/i;
  return JSON.parse(JSON.stringify(e, (k, v) => {
    if (typeof k === "string" && BLOCKLIST.test(k) && typeof v === "string" && v.length > 4) {
      return "[REDACTED]";
    }
    return v;
  }));
}
