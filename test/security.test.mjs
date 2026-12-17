import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isAbsolute } from "node:path";
import { mkdtempSync } from "node:fs";
import { childEnv, resolveExecutable, SAFE_PROCESS_PATH } from "../src/process.mjs";
import { resolveRunDirectory } from "../src/run-paths.mjs";

describe("filesystem and process trust boundaries", () => {
  it("keeps a valid run inside the configured root", () => {
    const root = mkdtempSync(join(tmpdir(), "ns-run-root-"));
    try {
      assert.equal(resolveRunDirectory(root, "ns-safe-1"), join(root, "ns-safe-1"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects traversal, absolute paths, separators and dot-dot aliases", () => {
    const root = mkdtempSync(join(tmpdir(), "ns-run-root-"));
    try {
      for (const id of ["../../outside", "/tmp/outside", "nested/run", "..\\outside", "..", "bad\\run"]) {
        assert.throws(() => resolveRunDirectory(root, id));
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects a symlinked run directory that escapes the root", () => {
    const root = mkdtempSync(join(tmpdir(), "ns-run-root-"));
    const outside = mkdtempSync(join(tmpdir(), "ns-run-outside-"));
    try {
      symlinkSync(outside, join(root, "ns-link"), "dir");
      assert.throws(() => resolveRunDirectory(root, "ns-link"), /symlink/);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("resolves executables to absolute existing paths", () => {
    const node = resolveExecutable("node");
    assert.ok(isAbsolute(node));
    assert.ok(existsSync(node));
    assert.throws(() => resolveExecutable("nightshift-command-that-does-not-exist"), /not found/);
  });

  it("uses a fixed system PATH and never inherits API keys", () => {
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "test-only-value";
    try {
      const env = childEnv({ NODE_ENV: "test" });
      assert.equal(env.PATH, SAFE_PROCESS_PATH);
      assert.equal(env.NODE_ENV, "test");
      assert.equal(env.OPENAI_API_KEY, undefined);
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previous;
    }
  });
});
