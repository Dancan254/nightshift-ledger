/**
 * src/tirion/subagent.mjs — spawn `tirion` as a supervised subagent via CommandSubagentRunner.
 *
 * Uses real Tirion CLI: `tirion --prompt - --format result-json --cd <worktree>
 *   --session-id <id> --access workspace --no-memory-auto-save --resume-existing`
 *
 * Security model:
 * - LocalSandbox is rooted at the worktree (confines file tool access)
 * - inheritEnv: false is set explicitly — only named Tirion config vars pass through
 * - Explicit vars forwarded: TIRION_SETTINGS_PATH, TIRION_BUILD_PROVIDER_PROFILE, TIRION_BUILD_BASE_MODEL
 * - Token values and raw env dumps are never included in results or logs
 * - Changed files are derived from real `git status --porcelain` after Tirion exits
 */
import { CommandSubagentRunner, LocalSandbox, createShellSubagentProfile } from "@future-agi/omega-core";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { tirionBin } from "../config.mjs";
import { childEnv, resolveExecutable, SAFE_PROCESS_PATH } from "../process.mjs";

/** Default timeout for a single Tirion repair run (10 minutes). */
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

/** Max changed files to report from a worktree (prevents giant payloads). */
const MAX_CHANGED_FILES = 50;

/**
 * Run Tirion in an isolated worktree to fix a single issue.
 *
 * @param {object} opts
 * @param {string} opts.workOrder   - The full prompt text (sent on stdin)
 * @param {string} opts.worktreePath - Absolute path to the isolated git worktree
 * @param {string} opts.sessionId   - Caller-provided stable session ID
 * @param {number} [opts.timeoutMs] - Override default timeout
 * @returns {Promise<TirionResult>}
 */
export async function runTirionSubagent({ workOrder, worktreePath, sessionId, timeoutMs }) {
  const bin = tirionBin();
  const timeout = timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // Create isolated temp dirs so Tirion test runs do not create runs/ or worktrees/ inside the worktree
  let tempBase = null;
  try { tempBase = mkdtempSync(join(tmpdir(), "ns-tirion-")); } catch { /* non-fatal */ }

  // Build explicit env: named Tirion config vars + test-artifact isolation dirs; no inherited secrets
  const tirionEnv = { TIRION_NO_CONFIRM: "1", PATH: SAFE_PROCESS_PATH };
  if (tempBase) {
    tirionEnv.NIGHTSHIFT_RUNS_DIR  = join(tempBase, "runs");
    tirionEnv.NIGHTSHIFT_WORKTREES = join(tempBase, "worktrees");
  }
  for (const v of ["TIRION_SETTINGS_PATH", "TIRION_BUILD_PROVIDER_PROFILE", "TIRION_BUILD_BASE_MODEL"]) {
    if (process.env[v]) tirionEnv[v] = process.env[v];
  }

  const profile = createShellSubagentProfile({
    id: `tirion-repair-${sessionId}`,
    name: "Tirion repair worker",
    command: resolveExecutable(bin),
    args: [
      "--prompt", "-",
      "--format", "result-json",
      "--cd", worktreePath,
      "--session-id", sessionId,
      "--access", "workspace",
      "--no-memory-auto-save",
      "--resume-existing",
    ],
    env: tirionEnv,
    timeoutMs: timeout,
  });

  // Sandbox rooted at worktree; inheritEnv explicitly false — only named Tirion vars forwarded
  const sandbox = new LocalSandbox({ root: worktreePath, inheritEnv: false });

  const runner = new CommandSubagentRunner({ defaultTimeoutMs: timeout });

  let result;
  try {
    result = await runner.run({
      task: workOrder,
      profile,
      sandbox,
      stdin: workOrder,
    });
  } finally {
    // Clean up isolated temp dirs after Tirion exits
    if (tempBase) {
      try { rmSync(tempBase, { recursive: true, force: true }); } catch { /* non-fatal */ }
    }
  }

  // Derive changed files from git status --porcelain (authoritative, not from Tirion JSON)
  const changedFiles = getChangedFilesFromWorktree(worktreePath);

  return parseTirionResult(result, sessionId, changedFiles);
}

/**
 * Derive changed files from `git status --porcelain` in the worktree.
 * Returns at most MAX_CHANGED_FILES entries.
 * @param {string} worktreePath
 * @returns {string[]}
 */
export function getChangedFilesFromWorktree(worktreePath) {
  try {
    const r = spawnSync(resolveExecutable("git"), ["status", "--porcelain"], {
      cwd: worktreePath,
      encoding: "utf8",
      timeout: 10_000,
      env: childEnv(),
    });
    if (r.status !== 0 || !r.stdout?.trimEnd()) return [];
    return r.stdout.trimEnd()
      .split("\n")
      .filter(Boolean)
      .map((line) => line.slice(3))   // Remove exactly the 3-char "XY " prefix; preserve path without trimming
      .filter(Boolean)
      .slice(0, MAX_CHANGED_FILES);
  } catch {
    return [];
  }
}

/**
 * Parse CommandSubagentRunner result into a structured TirionResult.
 * Changed files come from git, not from Tirion's JSON output.
 * @param {import("@future-agi/omega-core").SubagentRunResult} runResult
 * @param {string} sessionId
 * @param {string[]} changedFiles - derived from git status
 * @returns {TirionResult}
 */
function parseTirionResult(runResult, sessionId, changedFiles) {
  let resultJson = null;
  try {
    // `--format result-json` outputs a single JSON object on stdout
    resultJson = JSON.parse(runResult.stdout.trim());
  } catch {
    // stdout was not parseable JSON; treat as raw output
  }

  const status = runResult.status === "succeeded" && runResult.exitCode === 0
    ? "success"
    : runResult.timedOut ? "timed_out" : "failed";

  return {
    sessionId,
    status,
    exitCode: runResult.exitCode,
    timedOut: runResult.timedOut,
    cancelled: runResult.cancelled,
    durationMs: runResult.durationMs,
    // Outcome from --format result-json (evidence only, not authoritative for changed files)
    outcome: resultJson?.outcome ?? null,
    // Changed files derived from git status --porcelain (authoritative)
    changedFiles,
    rawOutput: runResult.stdout.slice(0, 4096),
    stderrPreview: runResult.stderr.slice(0, 2048),
    // Preserve a sanitized error message on failure (never log raw env or token values)
    error: status !== "success"
      ? (resultJson?.outcome?.error
          ?? resultJson?.error
          ?? (runResult.stderr.trim().slice(0, 512) || null))
      : null,
    evidence: runResult.evidence,
    runId: runResult.id,
  };
}

/**
 * @typedef {object} TirionResult
 * @property {string} sessionId
 * @property {"success"|"failed"|"timed_out"} status
 * @property {number} exitCode
 * @property {boolean} timedOut
 * @property {boolean} cancelled
 * @property {number} durationMs
 * @property {object|null} outcome
 * @property {string|null} error - sanitized error message on failure; null on success
 * @property {string[]} changedFiles - derived from git status --porcelain
 * @property {string} rawOutput
 * @property {string} stderrPreview
 * @property {object} evidence
 * @property {string} runId
 */
