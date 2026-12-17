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
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { loadConfig } from "../config.mjs";
import { getSonarProvider } from "../sonar/provider.mjs";
import { childEnv, resolveExecutable } from "../process.mjs";

const MAX_DIFF_LINES = 500;

/**
 * Check changed file paths against forbidden patterns and optional target-directory scope.
 * Exported for testability.
 * @param {string[]} changedFiles
 * @param {string|undefined} targetPath - e.g. "demo-target/src/app.mjs"
 * @returns {string[]} files that are forbidden or out-of-scope
 */
export function checkChangedFiles(changedFiles, targetPath) {
  const forbiddenPatterns = [
    /^\.git\//,
    /^\.env(?:$|\.)/,
    /^node_modules\//,
    /^runs\//,
    /^worktrees\//,
  ];
  const isForbidden = (p) => forbiddenPatterns.some((re) => re.test(p));
  // Reject paths outside the intended target directory (first path component of targetPath)
  const targetDir = (targetPath && targetPath.includes("/"))
    ? targetPath.split("/")[0]
    : null;
  return (changedFiles ?? []).filter(
    (f) => isForbidden(f) || (targetDir && !f.startsWith(targetDir + "/") && f !== targetDir)
  );
}

/**
 * Run tests in a worktree directory. Returns test result summary.
 * @param {string} cwd - path to run tests in
 * @param {string[]} [changedFiles] - changed paths used to find nested package test suites
 * @returns {{ passed: boolean, output: string, exitCode: number }}
 */
export function runTestsInWorktree(cwd, changedFiles = []) {
  // Isolate test artifacts: runs/ and worktrees/ are written to temp dirs outside the worktree
  let tempBase = null;
  try { tempBase = mkdtempSync(join(tmpdir(), "ns-verify-")); } catch { /* non-fatal */ }
  const testEnv = childEnv({
    NODE_ENV: "test",
    ...(tempBase ? {
      NIGHTSHIFT_RUNS_DIR:  join(tempBase, "runs"),
      NIGHTSHIFT_WORKTREES: join(tempBase, "worktrees"),
    } : {}),
  });

  try {
    // If package-lock.json exists but node_modules is absent, install dependencies first
    if (existsSync(join(cwd, "package-lock.json")) && !existsSync(join(cwd, "node_modules"))) {
      const installResult = spawnSync(
        resolveExecutable("npm"), ["ci", "--ignore-scripts", "--no-audit", "--no-fund"],
        { cwd, encoding: "utf8", timeout: 300_000, env: childEnv() }
      );
      if (installResult.status !== 0) {
        const installOutput = `${installResult.stdout ?? ""}${installResult.stderr ?? ""}`.slice(0, 4096);
        return {
          passed: false,
          output: `npm ci failed (exit ${installResult.status ?? -1}):\n${installOutput}`,
          exitCode: installResult.status ?? -1,
        };
      }
    }

    const testCommands = [["test"]];
    const nestedPackages = new Set();
    for (const file of changedFiles) {
      let dir = dirname(file);
      while (dir !== "." && dir !== "/") {
        if (existsSync(join(cwd, dir, "package.json"))) {
          nestedPackages.add(dir);
          break;
        }
        dir = dirname(dir);
      }
    }
    for (const dir of nestedPackages) testCommands.push(["--prefix", dir, "test"]);

    let output = "";
    for (const args of testCommands) {
      const r = spawnSync(resolveExecutable("npm"), args, {
        cwd,
        encoding: "utf8",
        timeout: 120_000,
        env: testEnv,
      });
      output += `${r.stdout ?? ""}${r.stderr ?? ""}`;
      if (r.status !== 0) {
        return { passed: false, output: output.slice(-8192), exitCode: r.status ?? -1 };
      }
    }
    return { passed: true, output: output.slice(-8192), exitCode: 0 };
  } finally {
    if (tempBase) {
      try { rmSync(tempBase, { recursive: true, force: true }); } catch { /* non-fatal cleanup */ }
    }
  }
}

/**
 * Read bounded diff for a worktree vs its upstream branch.
 * @param {string} worktreePath
 * @param {string} [base] - default "HEAD"
 * @returns {{ lines: number, diff: string, bounded: boolean }}
 */
export function readWorktreeDiff(worktreePath, base = "HEAD") {
  const r = spawnSync(resolveExecutable("git"), ["diff", base, "--stat", "--diff-filter=ACDMR"], {
    cwd: worktreePath,
    encoding: "utf8",
    timeout: 10_000,
    env: childEnv(),
  });
  const stat = r.stdout?.trim() ?? "";
  // Count changed lines from the stat summary line (e.g. "3 files changed, 12 insertions(+), 4 deletions(-)")
  const match = stat.match(/\b\d+ (?:insertions?|deletions?)\b/g);
  const lines = match
    ? match.reduce((sum, m) => sum + Number.parseInt(m, 10), 0)
    : 0;

  // Also get the actual diff (bounded)
  const diffR = spawnSync(resolveExecutable("git"), ["diff", base, "--unified=3"], {
    cwd: worktreePath,
    encoding: "utf8",
    timeout: 10_000,
    maxBuffer: 256 * 1024,
    env: childEnv(),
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

      // Reject changes to forbidden paths or outside the intended target scope
      const badPaths = checkChangedFiles(receipt.changedFiles, receipt.targetPath);
      if (badPaths.length > 0) {
        verifications.push({
          issueKey:    receipt.issueKey,
          passed:      false,
          diffLines:   0,
          diffBounded: true,
          testsPassed: false,
          testOutput:  "",
          diffStat:    "",
          reason:      `out_of_scope_paths: ${badPaths.join(", ")}`,
        });
        allTestsPassed = false;
        continue;
      }

      const diffResult = readWorktreeDiff(receipt.worktreePath);
      const testResult = runTestsInWorktree(receipt.worktreePath, receipt.changedFiles);

      const passed = diffResult.bounded && testResult.passed;
      if (!testResult.passed) allTestsPassed = false;

      verifications.push({
        issueKey:     receipt.issueKey,
        passed,
        diffLines:    diffResult.lines,
        diffBounded:  diffResult.bounded,
        testsPassed:  testResult.passed,
        testOutput:   testResult.output.slice(-2048),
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
