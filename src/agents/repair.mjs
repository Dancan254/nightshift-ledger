/**
 * src/agents/repair.mjs — Repair agent tool.
 * For each actionable issue: create isolated git worktree, run Tirion via
 * CommandSubagentRunner, capture evidence, journal for idempotency.
 *
 * Git safety:
 * - ensureWorktree checks spawn exit code and throws on failure
 * - Branch and worktree identity includes runId to prevent cross-cycle contamination
 * - On resume, only the same run's worktree is reused (branch name includes runId)
 */
import { tool } from "@future-agi/omega-core";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { childEnv, resolveExecutable } from "../process.mjs";
import { loadConfig } from "../config.mjs";
import { journalAppend, journalGet, journalHas } from "../journal.mjs";

/** Build a precise work order for Tirion, including Scout's narration note if provided. */
function buildWorkOrder(issue, scoutNote) {
  const lines = [
    `You are performing a safe, automated maintenance repair for SonarQube finding:`,
    ``,
    `Rule:      ${issue.rule}`,
    `Severity:  ${issue.severity}`,
    `File:      ${issue.component}`,
    `Line:      ${issue.line ?? "N/A"}`,
    `Message:   ${issue.message}`,
    ``,
    `Instructions:`,
    `1. Fix only this specific finding. Make the minimal code change required.`,
    `2. Do not alter logic, rename public symbols, or touch unrelated code.`,
    `3. After fixing, run the module's Maven or Gradle test suite to confirm no regression.`,
    `4. Report the files changed and confirm tests pass.`,
    `5. If you cannot fix this safely, reply with status "skipped" and reason.`,
    ``,
    `This is an automated maintenance task. No human is monitoring. Be precise.`,
  ];
  if (scoutNote) {
    lines.push(``, `Context from Scout agent:`, scoutNote.slice(0, 500));
  }
  return lines.join("\n");
}

/**
 * Create (or reuse) an isolated Git worktree for the repair.
 * Branch and worktree names include both issue key and runId to prevent cross-cycle contamination.
 *
 * @param {string} worktreesDir  - base directory for all worktrees
 * @param {string} branchName    - e.g. "nightshift/repair-{runId}-{issueKey}"
 * @param {string} runId         - run identifier
 * @returns {string} absolute worktree path
 * @throws {Error} if git worktree creation fails
 */
function ensureWorktree(worktreesDir, branchName, runId) {
  const safeName = branchName.replace(/\//g, "-").replace(/[^a-zA-Z0-9._-]/g, "-");
  const worktreePath = resolve(join(worktreesDir, safeName));

  if (existsSync(worktreePath)) {
    // Worktree already exists (e.g. resume of same run) — reuse it
    return worktreePath;
  }

  mkdirSync(worktreesDir, { recursive: true });

  // Create a new branch from HEAD and add the worktree
  const r = spawnSync(resolveExecutable("git"), ["worktree", "add", "-b", branchName, worktreePath, "HEAD"], {
    encoding: "utf8",
    timeout: 30_000,
    env: childEnv(),
  });

  if (r.status !== 0) {
    const stderr = (r.stderr ?? "").slice(0, 512);
    const error = r.error?.message ?? "";
    throw new Error(
      `git worktree add failed for branch "${branchName}": exit ${r.status}. ${stderr} ${error}`.trim()
    );
  }

  return worktreePath;
}

/**
 * Remove a git worktree after use.
 * @param {string} worktreePath
 * @param {string} branchName
 */
export function removeWorktree(worktreePath, branchName) {
  try {
    const git = resolveExecutable("git");
    spawnSync(git, ["worktree", "remove", "--force", worktreePath], { stdio: "ignore", env: childEnv() });
    spawnSync(git, ["branch", "-D", branchName], { stdio: "ignore", env: childEnv() });
  } catch { /* best-effort cleanup */ }
}

/**
 * Omega tool definition for the Repair step.
 * Input:  { runId: string, issues: IssueRecord[], scoutNote?: string }
 * Output: { receipts: RepairReceipt[] }
 */
export const repairTool = tool({
  name: "repair_step",
  description: "Run Tirion in an isolated git worktree to fix each SonarQube issue.",
  inputSchema: { type: "object", additionalProperties: true },
  execute: async ({ runId, issues, scoutNote }) => {
    // Allow injection of a custom subagent runner for testing
    const { runTirionSubagent } = await import("../tirion/subagent.mjs");
    return runRepairs({ runId, issues, scoutNote, runTirionSubagent });
  },
});

/**
 * Core repair logic, extracted for testability.
 * @param {object} opts
 * @param {string} opts.runId
 * @param {object[]} opts.issues
 * @param {string} [opts.scoutNote]       - optional Scout agent narration note
 * @param {Function} opts.runTirionSubagent - injectable for tests
 * @returns {Promise<{receipts: RepairReceipt[]}>}
 */
export async function runRepairs({ runId, issues, scoutNote, runTirionSubagent, _ensureWorktree }) {
  const config = loadConfig();
  const journalPath = join(config.runsDir, runId, "journal.jsonl");
  const sonarPrefix = `${config.sonarProjectKey}:`;
  const receipts = [];

  for (const issue of (issues ?? [])) {
    const ikey = `repair:${runId}:${issue.key}`;
    // Derive targetPath: strip the SonarQube project prefix from component (e.g. "org:path" → "path")
    const rawComp = issue.component ?? "";
    const targetPath = rawComp.startsWith(sonarPrefix) ? rawComp.slice(sonarPrefix.length) : rawComp;

    // Idempotency: skip if already completed (done entry has the receipt)
    const idoneKey = `${ikey}:done`;
    if (journalHas(journalPath, idoneKey)) {
      const cached = journalGet(journalPath, idoneKey, "receipt");
      if (cached) { receipts.push(cached); continue; }
    }

    // Branch and worktree include runId to prevent cross-cycle contamination
    const safeRunId = runId.replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 24);
    const safeIssueKey = issue.key.replace(/[^a-zA-Z0-9-]/g, "-");
    const branchName = `nightshift/repair-${safeRunId}-${safeIssueKey}`;
    let worktreePath;
    try {
      const _ew = _ensureWorktree ?? ensureWorktree;
      worktreePath = _ew(config.worktreesDir, branchName, runId);
    } catch (err) {
      const receipt = {
        issueKey:    issue.key,
        rule:        issue.rule,
        sessionId:   `ns-${runId}-${issue.key}`.slice(0, 64),
        branchName,
        worktreePath: null,
        targetPath,
        status:      "failed",
        changedFiles: [],
        durationMs:  0,
        outcome:     null,
        error:       String(err.message),
        completedAt: new Date().toISOString(),
      };
      receipts.push(receipt);
      journalAppend(journalPath, { idempotencyKey: idoneKey, kind: "repair_done", issueKey: issue.key, receipt });
      continue;
    }

    const sessionId = `ns-${runId}-${issue.key}`.slice(0, 64);
    const workOrder = buildWorkOrder(issue, scoutNote);

    // Record intent in journal before executing (idempotency guard)
    journalAppend(journalPath, {
      idempotencyKey: ikey,
      kind: "repair_start",
      issueKey: issue.key,
      branchName,
      worktreePath,
      sessionId,
    });

    let tirionResult;
    try {
      tirionResult = await runTirionSubagent({ workOrder, worktreePath, sessionId });
    } catch (err) {
      tirionResult = {
        sessionId,
        status: "failed",
        exitCode: -1,
        timedOut: false,
        cancelled: false,
        durationMs: 0,
        outcome: null,
        changedFiles: [],
        rawOutput: "",
        stderrPreview: String(err?.message ?? err).slice(0, 1024),
        evidence: {},
        runId: "",
        error: String(err?.message ?? err),
      };
    }

    const receipt = {
      issueKey:    issue.key,
      rule:        issue.rule,
      sessionId,
      branchName,
      worktreePath,
      targetPath,
      status:      tirionResult.status,
      changedFiles: tirionResult.changedFiles,
      durationMs:  tirionResult.durationMs,
      outcome:     tirionResult.outcome,
      error:       tirionResult.error ?? null,
      completedAt: new Date().toISOString(),
    };
    receipts.push(receipt);

    // Update journal with result
    journalAppend(journalPath, {
      idempotencyKey: idoneKey,
      kind: "repair_done",
      issueKey: issue.key,
      receipt,
    });
  }

  return { receipts };
}

/**
 * @typedef {object} RepairReceipt
 * @property {string} issueKey
 * @property {string} rule
 * @property {string} sessionId
 * @property {string} branchName
 * @property {string|null} worktreePath
 * @property {string} [targetPath] - component path with Sonar project prefix removed
 * @property {"success"|"failed"|"timed_out"} status
 * @property {string[]} changedFiles
 * @property {number} durationMs
 * @property {object|null} outcome
 * @property {string|null} error
 * @property {string} completedAt
 */
