import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function resolveRunDirectory(runsDir, runId) {
  if (!RUN_ID_PATTERN.test(runId) || runId.includes("..") || runId.includes("\\")) {
    throw new Error(`Invalid run ID: ${runId}`);
  }
  const root = resolve(runsDir);
  mkdirSync(root, { recursive: true });
  const target = resolve(root, runId);
  if (dirname(target) !== root) {
    throw new Error("Run directory escapes the configured runs root");
  }
  if (existsSync(target)) {
    const actualRoot = realpathSync(root);
    const actualTarget = realpathSync(target);
    if (dirname(actualTarget) !== actualRoot) {
      throw new Error("Run directory must not be a symlink outside the runs root");
    }
  }
  return target;
}

export function resolveTestDirectory(path) {
  if (!path) throw new Error("Test directory is required");
  const target = realpathSync(resolve(path));
  const tempRoot = realpathSync(resolve(process.env.TMPDIR ?? "/tmp"));
  if (!target.startsWith(`${tempRoot}${sep}`)) {
    throw new Error("Crash test directory must be inside the system temporary directory");
  }
  return target;
}
