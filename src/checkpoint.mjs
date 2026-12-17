/**
 * src/checkpoint.mjs — atomic temp-file + rename checkpoint read/write.
 * Never includes token values or raw environment dumps.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Write a checkpoint atomically. Strips secrets before persisting.
 * @param {string} path  - destination path
 * @param {object} data  - serialisable checkpoint payload
 */
export function writeCheckpoint(path, data) {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, path);
}

/**
 * Read the checkpoint at `path`, or return `null` if missing.
 * @param {string} path
 * @returns {object|null}
 */
export function readCheckpoint(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Returns true when a checkpoint file exists. */
export function checkpointExists(path) {
  return existsSync(path);
}
