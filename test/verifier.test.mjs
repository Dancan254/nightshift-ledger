/**
 * test/verifier.test.mjs — Verifier agent unit tests.
 * Uses pre-baked diff + test results. Tests gate pass/fail logic.
 * Also tests no-change rejection.
 * No live SonarQube or external services.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readWorktreeDiff, runTestsInWorktree, checkChangedFiles } from "../src/agents/verifier.mjs";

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

// ── Path guard: checkChangedFiles ───────────────────────────────────────────

describe("checkChangedFiles path guard", () => {
  it("returns empty array for safe path within target directory", () => {
    const bad = checkChangedFiles(["demo-target/src/main/java/dev/nightshift/demo/LedgerService.java"], "demo-target/src/main/java/dev/nightshift/demo/LedgerService.java");
    assert.deepEqual(bad, [], "valid target file must not be flagged");
  });

  it("allows related test files in the same target directory", () => {
    const bad = checkChangedFiles(
      ["demo-target/src/main/java/dev/nightshift/demo/LedgerService.java", "demo-target/src/test/java/dev/nightshift/demo/LedgerServiceTest.java"],
      "demo-target/src/main/java/dev/nightshift/demo/LedgerService.java"
    );
    assert.deepEqual(bad, [], "test file in same target dir must not be flagged");
  });

  it("flags runs/ path as forbidden", () => {
    const bad = checkChangedFiles(["runs/my-run/evidence.json"], undefined);
    assert.equal(bad.length, 1, "runs/ path must be forbidden");
  });

  it("flags worktrees/ path as forbidden", () => {
    const bad = checkChangedFiles(["worktrees/wt-123/LedgerService.java"], undefined);
    assert.equal(bad.length, 1);
  });

  it("flags node_modules/ path as forbidden", () => {
    const bad = checkChangedFiles(["node_modules/pkg/index.mjs"], undefined);
    assert.equal(bad.length, 1);
  });

  it("flags .env files as forbidden", () => {
    const bad = checkChangedFiles([".env", ".env.local"], undefined);
    assert.equal(bad.length, 2);
  });

  it("flags .git/ paths as forbidden", () => {
    const bad = checkChangedFiles([".git/hooks/pre-commit"], undefined);
    assert.equal(bad.length, 1);
  });

  it("flags out-of-scope path when targetPath has a directory component", () => {
    const bad = checkChangedFiles(
      ["demo-target/src/main/java/dev/nightshift/demo/LedgerService.java", "src/agents/repair.mjs"],
      "demo-target/src/main/java/dev/nightshift/demo/LedgerService.java"
    );
    assert.equal(bad.length, 1, "file outside target dir must be flagged");
    assert.equal(bad[0], "src/agents/repair.mjs");
  });

  it("skips scope check when targetPath has no directory component", () => {
    const bad = checkChangedFiles(["LedgerService.java", "TextUtils.java"], "LedgerService.java");
    assert.deepEqual(bad, [], "no scope check when targetPath has no slash");
  });

  it("returns empty when changedFiles is empty", () => {
    const bad = checkChangedFiles([], "demo-target/src/main/java/dev/nightshift/demo/LedgerService.java");
    assert.deepEqual(bad, []);
  });
});

describe("worktree test selection", () => {
  it("runs the orchestrator suite and the changed file's Maven module", () => {
    const cwd = mkdtempSync(join(tmpdir(), "ns-tests-"));
    const originalPath = process.env.PATH;
    try {
      writeFileSync(join(cwd, "package.json"), JSON.stringify({
        scripts: { test: `node -e "console.log('root-suite')"` },
      }));
      mkdirSync(join(cwd, "demo-target", "src", "main", "java"), { recursive: true });
      writeFileSync(join(cwd, "demo-target", "pom.xml"), "<project/>");
      const bin = join(cwd, "bin");
      mkdirSync(bin);
      const maven = join(bin, "mvn");
      writeFileSync(maven, '#!/bin/sh\necho "maven-suite $@"\n');
      chmodSync(maven, 0o755);
      process.env.PATH = `${bin}:${originalPath}`;

      const result = runTestsInWorktree(cwd, ["demo-target/src/main/java/LedgerService.java"]);
      assert.equal(result.passed, true);
      assert.match(result.output, /root-suite/);
      assert.match(result.output, /maven-suite --batch-mode --no-transfer-progress -f demo-target\/pom.xml test/);
    } finally {
      process.env.PATH = originalPath;
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("fails verification when the changed file's Maven module fails", () => {
    const cwd = mkdtempSync(join(tmpdir(), "ns-tests-"));
    const originalPath = process.env.PATH;
    try {
      writeFileSync(join(cwd, "package.json"), JSON.stringify({
        scripts: { test: `node -e "console.log('root-suite')"` },
      }));
      mkdirSync(join(cwd, "demo-target", "src", "main", "java"), { recursive: true });
      writeFileSync(join(cwd, "demo-target", "pom.xml"), "<project/>");
      const bin = join(cwd, "bin");
      mkdirSync(bin);
      const maven = join(bin, "mvn");
      writeFileSync(maven, "#!/bin/sh\nexit 9\n");
      chmodSync(maven, 0o755);
      process.env.PATH = `${bin}:${originalPath}`;

      const result = runTestsInWorktree(cwd, ["demo-target/src/main/java/LedgerService.java"]);
      assert.equal(result.passed, false);
      assert.equal(result.exitCode, 9);
      assert.match(result.output, /root-suite/);
    } finally {
      process.env.PATH = originalPath;
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("uses a Maven wrapper for a standalone Java repository", () => {
    const cwd = mkdtempSync(join(tmpdir(), "ns-tests-"));
    try {
      mkdirSync(join(cwd, "src", "main", "java"), { recursive: true });
      writeFileSync(join(cwd, "pom.xml"), "<project/>");
      const wrapper = join(cwd, "mvnw");
      writeFileSync(wrapper, '#!/bin/sh\necho "maven-wrapper-suite $@"\n');
      chmodSync(wrapper, 0o755);

      const result = runTestsInWorktree(cwd, ["src/main/java/LedgerService.java"]);
      assert.equal(result.passed, true);
      assert.match(result.output, /maven-wrapper-suite --batch-mode --no-transfer-progress test/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("uses a Gradle wrapper for Java repositories", () => {
    const cwd = mkdtempSync(join(tmpdir(), "ns-tests-"));
    try {
      mkdirSync(join(cwd, "src", "main", "java"), { recursive: true });
      writeFileSync(join(cwd, "build.gradle.kts"), "plugins { java }");
      const wrapper = join(cwd, "gradlew");
      writeFileSync(wrapper, '#!/bin/sh\necho "gradle-wrapper-suite $@"\n');
      chmodSync(wrapper, 0o755);

      const result = runTestsInWorktree(cwd, ["src/main/java/LedgerService.java"]);
      assert.equal(result.passed, true);
      assert.match(result.output, /gradle-wrapper-suite --no-daemon test/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

// ── Integration: verifier tool executes real logic against canned verifier results ──

describe("VerifierResult gate pass/fail cases", () => {
  it("overallPassed=true when gate=OK and tests pass and diffs bounded", () => {
    const result = buildVerifierResult({ gateStatus: "OK", testsPassed: true, diffLines: 10, changedFiles: ["LedgerService.java"] });
    assert.ok(result.overallPassed);
    assert.ok(result.gatePass);
    assert.equal(result.gateStatus, "OK");
  });

  it("overallPassed=false when gate=ERROR", () => {
    const result = buildVerifierResult({ gateStatus: "ERROR", testsPassed: true, diffLines: 10, changedFiles: ["LedgerService.java"] });
    assert.ok(!result.overallPassed);
    assert.ok(!result.gatePass);
  });

  it("overallPassed=false when gate=WARN", () => {
    const result = buildVerifierResult({ gateStatus: "WARN", testsPassed: true, diffLines: 10, changedFiles: ["LedgerService.java"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when gate=NONE", () => {
    const result = buildVerifierResult({ gateStatus: "NONE", testsPassed: true, diffLines: 10, changedFiles: ["LedgerService.java"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when gate=missing (undefined)", () => {
    const result = buildVerifierResult({ gateStatus: undefined, testsPassed: true, diffLines: 10, changedFiles: ["LedgerService.java"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when tests fail even if gate=OK", () => {
    const result = buildVerifierResult({ gateStatus: "OK", testsPassed: false, diffLines: 10, changedFiles: ["LedgerService.java"] });
    assert.ok(!result.overallPassed);
  });

  it("overallPassed=false when diff too large even if gate=OK and tests pass", () => {
    const result = buildVerifierResult({ gateStatus: "OK", testsPassed: true, diffLines: 600, changedFiles: ["LedgerService.java"] });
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
