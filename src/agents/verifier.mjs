/**
 * src/agents/verifier.mjs — Verifier agent tool.
 * Independently verifies each repair: diff review, test run, SonarQube quality gate.
 *
 * Gate rules:
 *   - SonarQube status OK  → passes
 *   - ERROR, WARN, NONE, or missing → BLOCKS publication
 *   - Tests must pass
 *   - Diff must be bounded (≤ 500 lines changed)
 *   - A "successful" worker that made NO changes is rejected (no-change verification failure)
 */
import { tool } from "@future-agi/omega-core";
import { spawnSync } from "node:child_process";
import { loadConfig } from "../config.mjs";
import { getSonarProvider } from "../sonar/provider.mjs";

const MAX_DIFF_LINES = 500;

/**
 * Run tests in a worktree directory. Returns test result summary.
 * @param {string} cwd - path to run tests in
 * @returns {{ passed: boolean, output: string, exitCode: number }}
 */
export function runTestsInWorktree(cwd) {
  const r = spawnSync("node", ["--test"], {
    cwd,
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, NODE_ENV: "test" },
  });
  const output = `${r.stdout}${r.stderr}`.slice(0, 8192);
  return {
    passed: r.status === 0,
    output,
    exitCode: r.status ?? -1,
  };
}

/**
 * Read bounded diff for a worktree vs its upstream branch.
 * @param {string} worktreePath
 * @param {string} [base] - default "HEAD"
 * @returns {{ lines: number, diff: string, bounded: boolean }}
 */
export function readWorktreeDiff(worktreePath, base = "HEAD") {
  const r = spawnSync("git", ["diff", base, "--stat", "--diff-filter=ACDMR"], {
    cwd: worktreePath,
    encoding: "utf8",
    timeout: 10_000,
  });
  const stat = r.stdout?.trim() ?? "";
  // Count changed lines from the stat summary line (e.g. "3 files changed, 12 insertions(+), 4 deletions(-)")
  const match = stat.match(/(\d+) insertion|(\d+) deletion/g);
  const lines = match
    ? match.reduce((sum, m) => sum + parseInt(m.match(/\d+/)[0], 10), 0)
    : 0;

  // Also get the actual diff (bounded)
  const diffR = spawnSync("git", ["diff", base, "--unified=3"], {
    cwd: worktreePath,
    encoding: "utf8",
    timeout: 10_000,
    maxBuffer: 256 * 1024,
  });

  return {
    lines,
    diff: diffR.stdout?.slice(0, 8192) ?? "",
    bounded: lines <= MAX_DIFF_LINES,
    stat,
  };
}

/**
 * Omega tool definition for the Verify step.
 * Input:  { runId: string, receipts: RepairReceipt[] }
 * Output: VerifierResult
 */
export const verifyTool = tool({
  name: "verify_step",
  description: "Verify each repair: diff review, test run, SonarQube quality gate.",
  inputSchema: { type: "object", additionalProperties: true },
  execute: async ({ runId, receipts }) => {
    const config = loadConfig();
    const provider = await getSonarProvider(config);

    const verifications = [];
    let allTestsPassed = true;

    for (const receipt of (receipts ?? [])) {
      if (receipt.status !== "success" || !receipt.worktreePath) {
        verifications.push({
          issueKey: receipt.issueKey,
          passed: false,
          reason: `repair ${receipt.status}`,
        });
        allTestsPassed = false;
        continue;
      }

      // Reject successful worker that made no changes
      if (!receipt.changedFiles?.length) {
        verifications.push({
          issueKey: receipt.issueKey,
          passed: false,
          diffLines: 0,
          diffBounded: true,
          testsPassed: false,
          testOutput: "",
          diffStat: "",
          reason: "no_changes_made",
        });
        allTestsPassed = false;
        continue;
      }

      const diffResult = readWorktreeDiff(receipt.worktreePath);
      const testResult = runTestsInWorktree(receipt.worktreePath);

      const passed = diffResult.bounded && testResult.passed;
      if (!testResult.passed) allTestsPassed = false;

      verifications.push({
        issueKey:     receipt.issueKey,
        passed,
        diffLines:    diffResult.lines,
        diffBounded:  diffResult.bounded,
        testsPassed:  testResult.passed,
        testOutput:   testResult.output.slice(0, 2048),
        diffStat:     diffResult.stat,
        reason:       passed ? "ok" : (!diffResult.bounded ? "diff_too_large" : "tests_failed"),
      });
    }

    // SonarQube quality gate — gate on OK only
    let gateStatus = "NONE";
    let gateConditions = [];
    try {
      const gate = await provider.fetchQualityGate(config);
      gateStatus = gate.status ?? "NONE";
      gateConditions = gate.conditions ?? [];
    } catch {
      gateStatus = "ERROR";
    }

    // Gate logic: only OK passes
    const gatePass = gateStatus === "OK";
    if (!gatePass) allTestsPassed = false;

    const overallPassed = allTestsPassed && gatePass &&
      verifications.every((v) => v.passed);

    return {
      runId,
      verifications,
      gateStatus,
      gateConditions,
      gatePass,
      overallPassed,
      verifiedAt: new Date().toISOString(),
    };
  },
});

/**
 * @typedef {object} VerifierResult
 * @property {string} runId
 * @property {object[]} verifications
 * @property {"OK"|"ERROR"|"WARN"|"NONE"} gateStatus
 * @property {object[]} gateConditions
 * @property {boolean} gatePass
 * @property {boolean} overallPassed
 * @property {string} verifiedAt
 */
