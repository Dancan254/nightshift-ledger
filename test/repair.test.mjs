/**
 * test/repair.test.mjs — Repair agent unit tests.
 * Uses a subagent double (echo-only child). No live Tirion, no network.
 */
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";

import { runRepairs } from "../src/agents/repair.mjs";

/** Deterministic test double: simulates a successful Tirion run. */
function successSubagentDouble({ sessionId }) {
  return Promise.resolve({
    sessionId,
    status: "success",
    exitCode: 0,
    timedOut: false,
    cancelled: false,
    durationMs: 42,
    outcome: { status: "completed", summary: "Fixed." },
    changedFiles: ["demo-target/src/main/java/dev/nightshift/demo/LedgerService.java"],
    rawOutput: '{"outcome":{"status":"completed"}}',
    stderrPreview: "",
    evidence: {},
    runId: `run-${sessionId}`,
  });
}

/** Deterministic test double: simulates a failed Tirion run. */
function failSubagentDouble({ sessionId }) {
  return Promise.resolve({
    sessionId,
    status: "failed",
    exitCode: 1,
    timedOut: false,
    cancelled: false,
    durationMs: 10,
    outcome: null,
    changedFiles: [],
    rawOutput: "",
    stderrPreview: "Error: could not fix",
    evidence: {},
    runId: `run-${sessionId}`,
  });
}

function makeTempRunDir() {
  const id = randomBytes(6).toString("hex");
  const dir = join(tmpdir(), `nightshift-test-${id}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

describe("runRepairs", () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = makeTempRunDir();
    // Override runsDir for config loading
    process.env.NIGHTSHIFT_RUNS_DIR = tmpDir;
    process.env.NIGHTSHIFT_WORKTREES = join(tmpDir, "worktrees");
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.NIGHTSHIFT_RUNS_DIR;
    delete process.env.NIGHTSHIFT_WORKTREES;
  });

  it("returns receipts for all issues", async () => {
    const issues = [
      { key: "A1", rule: "java:S1481", severity: "MINOR", component: "LedgerService.java", line: 7, message: "unused" },
      { key: "A2", rule: "java:S1854", severity: "MINOR", component: "TextUtils.java", line: 12, message: "assign" },
    ];
    const result = await runRepairs({
      runId: "test-run-001",
      issues,
      runTirionSubagent: successSubagentDouble,
      _ensureWorktree: (_, branchName) => join(tmpDir, branchName.replace(/\//g, "-")),
    });
    assert.ok(Array.isArray(result.receipts), "receipts is array");
    assert.equal(result.receipts.length, 2, "one receipt per issue");
    assert.equal(result.receipts[0].status, "success");
    assert.equal(result.receipts[0].issueKey, "A1");
    assert.deepEqual(result.receipts[0].changedFiles, ["demo-target/src/main/java/dev/nightshift/demo/LedgerService.java"]);
  });

  it("records failed status when subagent returns failure", async () => {
    const issues = [
      { key: "B1", rule: "java:S1481", severity: "MINOR", component: "LedgerService.java", line: 7, message: "unused" },
    ];
    const result = await runRepairs({
      runId: "test-run-002",
      issues,
      runTirionSubagent: failSubagentDouble,
      _ensureWorktree: (_, branchName) => join(tmpDir, branchName.replace(/\//g, "-")),
    });
    assert.equal(result.receipts.length, 1);
    assert.equal(result.receipts[0].status, "failed");
  });

  it("handles empty issue list", async () => {
    const result = await runRepairs({
      runId: "test-run-003",
      issues: [],
      runTirionSubagent: successSubagentDouble,
      _ensureWorktree: (_, branchName) => join(tmpDir, branchName.replace(/\//g, "-")),
    });
    assert.deepEqual(result.receipts, []);
  });

  it("is idempotent: does not rerun completed repairs (journal dedup)", async () => {
    const issues = [
      { key: "C1", rule: "java:S1481", severity: "MINOR", component: "LedgerService.java", line: 7, message: "unused" },
    ];
    let callCount = 0;
    const countingDouble = (opts) => {
      callCount++;
      return successSubagentDouble(opts);
    };

    const mockEnsureWorktree = (_, branchName) => join(tmpDir, branchName.replace(/\//g, "-"));
    // First run
    await runRepairs({ runId: "test-run-004", issues, runTirionSubagent: countingDouble, _ensureWorktree: mockEnsureWorktree });
    assert.equal(callCount, 1, "subagent called once on first run");

    // Second run with same runId — journal dedup should skip
    await runRepairs({ runId: "test-run-004", issues, runTirionSubagent: countingDouble, _ensureWorktree: mockEnsureWorktree });
    assert.equal(callCount, 1, "subagent NOT called again on resume");
  });

  it("captures evidence from subagent result", async () => {
    const issues = [
      { key: "D1", rule: "java:S1854", severity: "MINOR", component: "TextUtils.java", line: 1, message: "useless" },
    ];
    const result = await runRepairs({
      runId: "test-run-005",
      issues,
      runTirionSubagent: successSubagentDouble,
      _ensureWorktree: (_, branchName) => join(tmpDir, branchName.replace(/\//g, "-")),
    });
    const r = result.receipts[0];
    assert.equal(r.sessionId, `ns-test-run-005-D1`.slice(0, 64));
    assert.ok(r.completedAt);
    assert.ok(r.branchName.startsWith("nightshift/repair-"));
  });
});
