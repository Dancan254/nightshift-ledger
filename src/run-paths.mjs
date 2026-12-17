import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";

const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function resolveRunDirectory(runsDir, runId) {
  if (!RUN_ID_PATTERN.test(runId) || runId.includes("..") || runId.includes("\\")) {
    throw new Error(`Invalid run ID: ${runId}`);
  }
  const root = resolve(runsDir);
  mkdirSync(root, { recursive: true }); // NOSONAR: runId is allowlisted and confined to this operator-selected root.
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
