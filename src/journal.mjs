/**
 * src/journal.mjs — append-only JSONL side-effect journal with idempotency keys.
 * Records every durable action before execution. On resume, completed entries are skipped.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Append one journal entry.
 * @param {string} path - journal file path
 * @param {object} entry - must include an `idempotencyKey` string
 */
export function journalAppend(path, entry) {
  if (!entry.idempotencyKey) throw new Error("journal entry must have an idempotencyKey");
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify({ ...entry, recordedAt: new Date().toISOString() }) + "\n");
}

/**
 * Read all journal entries from `path`.
 * @param {string} path
 * @returns {object[]}
 */
export function journalRead(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .filter(Boolean);
}

/**
 * Returns true when an entry with `idempotencyKey` already exists in the journal.
 * @param {string} path
 * @param {string} key
 */
export function journalHas(path, key) {
  return journalRead(path).some((e) => e.idempotencyKey === key);
}

/**
 * Returns the value at `resultField` from the first matching entry, or `undefined`.
 * @param {string} path
 * @param {string} key
 * @param {string} [resultField]
 */
export function journalGet(path, key, resultField) {
  const entry = journalRead(path).find((e) => e.idempotencyKey === key);
  if (!entry) return undefined;
  return resultField ? entry[resultField] : entry;
}
