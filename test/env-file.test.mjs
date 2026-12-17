/**
 * test/env-file.test.mjs — Asserts that the runtime entry scripts (shift, demo,
 * report) are launched with --env-file-if-exists=.env and that test scripts are not.
 *
 * No live process is started; we inspect the package.json scripts directly.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(HERE, "../package.json"), "utf8"));
const { scripts } = pkg;

const ENV_FLAG = "--env-file-if-exists=.env";

describe("package.json env-file flag", () => {
  for (const name of ["shift", "demo", "report"]) {
    it(`'${name}' script carries ${ENV_FLAG}`, () => {
      assert.ok(
        scripts[name]?.includes(ENV_FLAG),
        `Expected '${name}' to include '${ENV_FLAG}', got: ${scripts[name]}`
      );
    });
  }

  for (const name of ["test", "test:crash"]) {
    it(`'${name}' script does NOT carry ${ENV_FLAG}`, () => {
      assert.ok(
        !scripts[name]?.includes(ENV_FLAG),
        `Expected '${name}' NOT to include '${ENV_FLAG}', got: ${scripts[name]}`
      );
    });
  }
});
