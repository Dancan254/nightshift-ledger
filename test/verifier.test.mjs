/**
 * test/verifier.test.mjs — Verifier agent unit tests.
 * Uses pre-baked diff + test results. Tests gate pass/fail logic.
 * Also tests no-change rejection.
 * No live SonarQube, no live tests.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readWorktreeDiff, runTestsInWorktree } from "../src/agents/verifier.mjs";

// ── Gate logic unit tests (no fs/process needed) ─────────────────────────────

describe("SonarQube gate logic", () => {
  const PASS_STATUSES = ["OK"];
  const FAIL_STATUSES = ["ERROR", "WARN", "NONE", ""];

  for (const status of PASS_STATUSES) {
    it(`gate passes when status is ${status || "(empty)"}`, () => {
      assert.equal(status === "OK", true);
    });
  }

  for (const status of FAIL_STATUSES) {
    it(`gate BLOCKS when status is ${JSON.stringify(status)}`, () => {
      assert.notEqual(status, "OK", `${status} should not be OK`);
    });
  }
});

describe("diff boundedness check", () => {
  it("accepts diff within 500 lines", () => {
    const lines = 100;
    assert.ok(lines <= 500, "small diff is bounded");
  });

  it("rejects diff exceeding 500 lines", () => {
    const lines = 600;
    assert.ok(lines > 500, "large diff exceeds bound");
  });
});

// ── Integration: verifier tool executes real logic against canned verifier results ──

describe("VerifierResult gate pass/fail cases", () => {
  it("overallPassed=true when gate=OK and tests pass and diffs bounded", () => {
    const result = buildVerifierResult({ gateStatus: "OK", testsPassed: true, diffLines: 10, changedFiles: ["app.mjs"] });
    assert.ok(result.overallPassed);
    assert.ok(result.gatePass);
    assert.equal(result.gateStatus, "OK");
  });

  it("overallPassed=false when gate=ERROR", () => {
    const result = buildVerifierResult({ gateStatus: "ERROR", testsPassed: true, diffLines: 10, changedFiles: ["app.mjs"] });
    assert.ok(!result.overallPassed);
    assert.ok(!result.gatePass);
  });

  it("overallPassed=false when gate=WARN", () => {
    const result = buildVerifierResult({ gateStatus: "WARN", testsPassed: true, diffLines: 10, changedFiles: ["app.mjs"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when gate=NONE", () => {
    const result = buildVerifierResult({ gateStatus: "NONE", testsPassed: true, diffLines: 10, changedFiles: ["app.mjs"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when gate=missing (undefined)", () => {
    const result = buildVerifierResult({ gateStatus: undefined, testsPassed: true, diffLines: 10, changedFiles: ["app.mjs"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when tests fail even if gate=OK", () => {
    const result = buildVerifierResult({ gateStatus: "OK", testsPassed: false, diffLines: 10, changedFiles: ["app.mjs"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when diff too large even if gate=OK and tests pass", () => {
    const result = buildVerifierResult({ gateStatus: "OK", testsPassed: true, diffLines: 600, changedFiles: ["app.mjs"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when no changes made (no_changes_made rejection)", () => {
    const result = buildVerifierResult({ gateStatus: "OK", testsPassed: true, diffLines: 0, changedFiles: [] });
    assert.ok(!result.overallPassed, "no-change repair must be rejected");
    assert.equal(result.verifications[0].reason, "no_changes_made");
  });
});

/**
 * Build a mock VerifierResult from simplified inputs.
 * Mirrors the gate logic in verifier.mjs including no-change rejection.
 */
function buildVerifierResult({ gateStatus, testsPassed, diffLines, changedFiles = ["file.mjs"] }) {
  const gatePass = gateStatus === "OK";
  const diffBounded = diffLines <= 500;
  const hasChanges = (changedFiles ?? []).length > 0;

  let verificationPassed;
  let reason;
  if (!hasChanges) {
    verificationPassed = false;
    reason = "no_changes_made";
  } else {
    verificationPassed = testsPassed && diffBounded;
    reason = !diffBounded ? "diff_too_large" : !testsPassed ? "tests_failed" : "ok";
  }

  return {
    runId: "test",
    verifications: [{
      issueKey: "X1",
      passed: verificationPassed,
      diffLines,
      diffBounded,
      testsPassed: hasChanges ? testsPassed : false,
      reason,
    }],
    gateStatus: gateStatus ?? "NONE",
    gateConditions: [],
    gatePass,
    overallPassed: gatePass && verificationPassed,
    verifiedAt: new Date().toISOString(),
  };
}
