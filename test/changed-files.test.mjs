/**
 * test/changed-files.test.mjs — Regression tests for getChangedFilesFromWorktree.
 *
 * Proves that paths are returned intact even when git status --porcelain
 * emits a leading-space status code on the first line (e.g. " M path").
 * Uses a real temporary git repository so the test covers actual git output.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { getChangedFilesFromWorktree } from "../src/tirion/subagent.mjs";

/** Create a minimal temp git repo with an initial commit. */
function makeTempGitRepo() {
  const dir = mkdtempSync(join(tmpdir(), "ns-cf-test-"));
  spawnSync("git", ["init"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.email", "test@test.local"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.name", "Test"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "commit.gpgsign", "false"], { cwd: dir, encoding: "utf8" });
  writeFileSync(join(dir, "README.md"), "# test repo\n");
  spawnSync("git", ["add", "README.md"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["commit", "-m", "chore: initial test repo", "--no-gpg-sign", "--no-verify"], { cwd: dir, encoding: "utf8" });
  return dir;
}

describe("getChangedFilesFromWorktree", () => {
  it("returns intact path for unstaged modified file — demo-target/src/app.mjs", () => {
    // This is the regression case: " M demo-target/src/app.mjs" in porcelain output.
    // The leading space was previously stripped by trim() before slice(3), yielding
    // "emo-target/src/app.mjs". The fix uses trimEnd() instead.
    const dir = makeTempGitRepo();
    try {
      mkdirSync(join(dir, "demo-target", "src"), { recursive: true });
      writeFileSync(join(dir, "demo-target", "src", "app.mjs"), "initial content\n");
      spawnSync("git", ["add", "demo-target/src/app.mjs"], { cwd: dir, encoding: "utf8" });
      spawnSync("git", ["commit", "-m", "add app"], { cwd: dir, encoding: "utf8" });

      // Modify (unstaged) → produces " M demo-target/src/app.mjs" in porcelain output
      writeFileSync(join(dir, "demo-target", "src", "app.mjs"), "modified content\n");

      const files = getChangedFilesFromWorktree(dir);
      assert.ok(
        files.includes("demo-target/src/app.mjs"),
        `expected "demo-target/src/app.mjs" in [${files.join(", ")}]`
      );
      assert.ok(
        !files.includes("emo-target/src/app.mjs"),
        "must NOT return truncated path (regression: trim() removed leading space)"
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns intact path for staged modified file (M  prefix)", () => {
    const dir = makeTempGitRepo();
    try {
      writeFileSync(join(dir, "app.mjs"), "initial\n");
      spawnSync("git", ["add", "app.mjs"], { cwd: dir, encoding: "utf8" });
      spawnSync("git", ["commit", "-m", "add"], { cwd: dir, encoding: "utf8" });
      writeFileSync(join(dir, "app.mjs"), "modified\n");
      // Stage the change → "M  app.mjs" in porcelain output (staged)
      spawnSync("git", ["add", "app.mjs"], { cwd: dir, encoding: "utf8" });

      const files = getChangedFilesFromWorktree(dir);
      assert.ok(files.includes("app.mjs"), `expected "app.mjs" in [${files.join(", ")}]`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns intact path for untracked file (?? prefix)", () => {
    const dir = makeTempGitRepo();
    try {
      writeFileSync(join(dir, "untracked.mjs"), "new file\n");
      const files = getChangedFilesFromWorktree(dir);
      assert.ok(files.includes("untracked.mjs"), `expected "untracked.mjs" in [${files.join(", ")}]`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns multiple changed files", () => {
    const dir = makeTempGitRepo();
    try {
      writeFileSync(join(dir, "fileA.mjs"), "initial A\n");
      writeFileSync(join(dir, "fileB.mjs"), "initial B\n");
      spawnSync("git", ["add", "."], { cwd: dir, encoding: "utf8" });
      spawnSync("git", ["commit", "-m", "add both"], { cwd: dir, encoding: "utf8" });

      writeFileSync(join(dir, "fileA.mjs"), "modified A\n");
      writeFileSync(join(dir, "fileC.mjs"), "new C\n");  // untracked

      const files = getChangedFilesFromWorktree(dir);
      assert.ok(files.includes("fileA.mjs"), "fileA.mjs (modified)");
      assert.ok(files.includes("fileC.mjs"), "fileC.mjs (untracked)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns empty array for clean repo (no changes)", () => {
    // Use a fresh git init without any staged/untracked files to guarantee clean state.
    const dir = mkdtempSync(join(tmpdir(), "ns-cf-clean-"));
    spawnSync("git", ["init"], { cwd: dir, encoding: "utf8" });
    try {
      const files = getChangedFilesFromWorktree(dir);
      assert.deepEqual(files, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
