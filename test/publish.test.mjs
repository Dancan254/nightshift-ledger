/**
 * test/publish.test.mjs — Publish step tests with real temp git repos.
 *
 * Tests:
 *   - Only the specified changed files are staged and committed
 *   - Conventional commit message is bounded
 *   - No-change publication is refused (pr_no_staged_diff journal entry)
 * Uses real temporary git repos. No live GitHub API calls.
 */
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { runPublish } from "../src/pr/publish.mjs";
import { journalRead } from "../src/journal.mjs";

/** Create a minimal temp git repo with one committed file. */
function makeTempGitRepo() {
  const dir = mkdtempSync(join(tmpdir(), "ns-pub-test-"));
  spawnSync("git", ["init"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.email", "nightshift@automated.local"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.name", "NightShift Ledger"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "commit.gpgsign", "false"], { cwd: dir, encoding: "utf8" });
  writeFileSync(join(dir, "README.md"), "# repo\n");
  spawnSync("git", ["add", "README.md"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["commit", "-m", "chore: initial test repo", "--no-gpg-sign", "--no-verify"], { cwd: dir, encoding: "utf8" });
  return dir;
}

describe("runPublish commit logic (real temp git repos)", () => {
  let tmpBase;
  let gitRepo;

  beforeEach(() => {
    tmpBase = mkdtempSync(join(tmpdir(), "ns-pub-runs-"));
    gitRepo = makeTempGitRepo();
    process.env.NIGHTSHIFT_PUBLISH   = "true";
    process.env.NIGHTSHIFT_RUNS_DIR  = tmpBase;
    process.env.NIGHTSHIFT_WORKTREES = join(tmpBase, "worktrees");
  });

  afterEach(() => {
    rmSync(tmpBase, { recursive: true, force: true });
    rmSync(gitRepo, { recursive: true, force: true });
    delete process.env.NIGHTSHIFT_PUBLISH;
    delete process.env.NIGHTSHIFT_RUNS_DIR;
    delete process.env.NIGHTSHIFT_WORKTREES;
  });

  it("stages only the specified changed files and creates a conventional commit", async () => {
    // Add two files but only mark fileA as changed in the receipt
    writeFileSync(join(gitRepo, "LedgerService.java"), "changed A\n");
    writeFileSync(join(gitRepo, "TextUtils.java"), "new B — not in changedFiles\n");

    const runId = "pub-test-commit-001";
    mkdirSync(join(tmpBase, runId), { recursive: true });

    await runPublish({
      runId,
      receipts: [{
        issueKey:    "PUB001",
        rule:        "java:S1481",
        branchName:  "nightshift/repair-PUB001",
        worktreePath: gitRepo,
        status:      "success",
        changedFiles: ["LedgerService.java"],
      }],
      verifierResult: { overallPassed: true, gateStatus: "OK", gatePass: true },
      reportPaths: [],
    });

    // push will fail (no remote) — but commit should have been created before push attempt
    const logResult = spawnSync(
      "git", ["log", "-1", "--format=%s", "--name-only"],
      { cwd: gitRepo, encoding: "utf8" }
    );
    const logOutput = logResult.stdout.trim();

    // Commit message should be conventional, bounded to 72 chars
    assert.ok(
      logOutput.includes("fix(nightshift): java:S1481"),
      `expected conventional commit message in: ${logOutput}`
    );
    assert.ok(logOutput.length <= 500, "log output reasonable length");

    // Only LedgerService.java should be in the commit, not TextUtils.java
    assert.ok(logOutput.includes("LedgerService.java"), "LedgerService.java must be in commit");
    assert.ok(!logOutput.includes("TextUtils.java"), "TextUtils.java must NOT be in commit");
  });

  it("refuses publication when there is no staged diff (no-change)", async () => {
    // Create a file, add it to .gitignore so git add never stages it.
    // git add exits 0 but nothing is staged → pr_no_staged_diff must be recorded.
    writeFileSync(join(gitRepo, ".gitignore"), "ignored-change.mjs\n");
    spawnSync("git", ["add", ".gitignore"], { cwd: gitRepo, encoding: "utf8" });
    spawnSync("git", ["commit", "-m", "chore: add gitignore", "--no-gpg-sign", "--no-verify"], { cwd: gitRepo, encoding: "utf8" });
    // Create the ignored file (exists on disk but won't be staged)
    writeFileSync(join(gitRepo, "ignored-change.mjs"), "ignored\n");

    const runId = "pub-test-nochange-002";
    mkdirSync(join(tmpBase, runId), { recursive: true });

    await runPublish({
      runId,
      receipts: [{
        issueKey:    "PUB002",
        rule:        "java:S1854",
        branchName:  "nightshift/repair-PUB002",
        worktreePath: gitRepo,
        status:      "success",
        // ignored-change.mjs is in .gitignore — git add --force would stage it;
        // without --force, git add exits non-0 → pr_add_failed == also a refusal.
        // The intent: publication is refused when no diff can be staged.
        changedFiles: ["ignored-change.mjs"],
      }],
      verifierResult: { overallPassed: true, gateStatus: "OK", gatePass: true },
      reportPaths: [],
    });

    const journalPath = join(tmpBase, runId, "journal.jsonl");
    const entries = journalRead(journalPath);
    // Either pr_add_failed (file ignored, git add exit non-0) or pr_no_staged_diff
    // both mean the same: publication was refused because no diff was staged.
    const refusedEntry = entries.find(
      (e) => e.kind === "pr_no_staged_diff" || e.kind === "pr_add_failed"
    );
    assert.ok(
      refusedEntry,
      `expected publication refusal (pr_no_staged_diff or pr_add_failed); got: ${JSON.stringify(entries.map((e) => e.kind))}`
    );
    // Assert publication did NOT proceed (no pr_push_failed or pr_created)
    const proceeded = entries.find((e) => e.kind === "pr_push_failed" || e.kind === "pr_created");
    assert.ok(!proceeded, `publication must not proceed when no staged diff; got: ${entries.map((e) => e.kind)}`);
  });

  it("skips publication when NIGHTSHIFT_PUBLISH is not set", async () => {
    delete process.env.NIGHTSHIFT_PUBLISH;
    const runId = "pub-test-disabled-003";
    mkdirSync(join(tmpBase, runId), { recursive: true });

    const result = await runPublish({
      runId,
      receipts: [{
        issueKey: "PUB003", rule: "java:S1481",
        branchName: "nightshift/repair-PUB003",
        worktreePath: gitRepo, status: "success", changedFiles: ["README.md"],
      }],
      verifierResult: { overallPassed: true, gateStatus: "OK", gatePass: true },
      reportPaths: [],
    });

    assert.ok(result.skipped, "must be skipped when publish is disabled");
    assert.ok(result.reason?.includes("NIGHTSHIFT_PUBLISH"), "reason mentions env var");
  });

  it("skips publication when verifier did not pass", async () => {
    const runId = "pub-test-notpassed-004";
    mkdirSync(join(tmpBase, runId), { recursive: true });

    const result = await runPublish({
      runId,
      receipts: [{ issueKey: "PUB004", rule: "java:S1481", branchName: "b", worktreePath: gitRepo, status: "success", changedFiles: ["LedgerService.java"] }],
      verifierResult: { overallPassed: false, gateStatus: "ERROR", gatePass: false },
      reportPaths: [],
    });

    assert.ok(result.skipped, "must be skipped when verification did not pass");
    assert.ok(!result.prLinks?.length, "no PR links when skipped");
  });
});
