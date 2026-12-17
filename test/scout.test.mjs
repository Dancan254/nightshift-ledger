/**
 * test/scout.test.mjs — Scout agent unit tests.
 * Uses fixture SonarQube provider. No live network, no Tirion.
 * Also tests optional SonarQube token (public project support).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { filterIssues, ALLOWED_RULE_IDS } from "../src/agents/scout.mjs";
import { FixtureSonarProvider } from "../src/sonar/fixture.mjs";
import { HttpSonarProvider } from "../src/sonar/http.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = join(HERE, "fixtures/sonar-issues.json");

describe("filterIssues", () => {
  it("separates allowed rules as actionable and others as skipped", () => {
    const raw = [
      { key: "A1", rule: "java:S1481", severity: "MINOR", component: "LedgerService.java", line: 7, message: "unused var", status: "OPEN" },
      { key: "A2", rule: "java:S1854", severity: "MINOR", component: "TextUtils.java", line: 12, message: "useless assign", status: "OPEN" },
      { key: "A3", rule: "java:S2201", severity: "MAJOR", component: "LedgerService.java", line: 20, message: "unused return", status: "OPEN" },
      { key: "A4", rule: "java:S9999", severity: "BLOCKER", component: "LedgerService.java", line: 30, message: "other", status: "OPEN" },
    ];
    const { actionable, skipped } = filterIssues(raw);
    assert.equal(actionable.length, 2, "2 allowed-rule issues");
    assert.equal(skipped.length, 2, "2 non-allowed issues");
    assert.ok(actionable.every((i) => ALLOWED_RULE_IDS.has(i.rule)));
    assert.ok(skipped.every((i) => !ALLOWED_RULE_IDS.has(i.rule)));
  });

  it("sets disposition=ACTIONABLE for allowed, SKIPPED for others", () => {
    const raw = [
      { key: "B1", rule: "java:S1128", severity: "MINOR", component: "LedgerService.java", line: 3, message: "unused import", status: "OPEN" },
      { key: "B2", rule: "java:SUNKNOWN", severity: "MINOR", component: "LedgerService.java", line: 2, message: "other", status: "OPEN" },
    ];
    const { actionable, skipped } = filterIssues(raw);
    assert.equal(actionable[0].disposition, "ACTIONABLE");
    assert.equal(skipped[0].disposition, "SKIPPED");
  });

  it("handles empty input", () => {
    const { actionable, skipped } = filterIssues([]);
    assert.equal(actionable.length, 0);
    assert.equal(skipped.length, 0);
  });
});

describe("FixtureSonarProvider", () => {
  it("loads issues from fixture file", async () => {
    const provider = new FixtureSonarProvider(FIXTURE_PATH);
    const issues = await provider.fetchIssues({});
    assert.ok(Array.isArray(issues), "returns array");
    assert.ok(issues.length > 0, "has issues");
    assert.ok(issues.every((i) => i._fixture === true), "all stamped as fixture");
  });

  it("includes both allowed and non-allowed rules", async () => {
    const provider = new FixtureSonarProvider(FIXTURE_PATH);
    const issues = await provider.fetchIssues({});
    const { actionable, skipped } = filterIssues(issues);
    assert.ok(actionable.length > 0, "has actionable");
    assert.ok(skipped.length > 0, "has skipped (non-allowed rule in fixture)");
  });

  it("fetchQualityGate returns OK from fixture", async () => {
    const provider = new FixtureSonarProvider(FIXTURE_PATH);
    const gate = await provider.fetchQualityGate({});
    assert.equal(gate.status, "OK");
    assert.equal(gate._fixture, true);
  });
});

describe("ALLOWED_RULE_IDS", () => {
  it("contains exactly the 5 expected rule IDs", () => {
    const expected = [
      "java:S1481",
      "java:S1854",
      "java:S1128",
      "java:S1068",
      "java:S1155",
    ];
    for (const rule of expected) {
      assert.ok(ALLOWED_RULE_IDS.has(rule), `should include ${rule}`);
    }
    assert.equal(ALLOWED_RULE_IDS.size, 5);
  });
});

describe("HttpSonarProvider optional token (public project support)", () => {
  it("does not throw when sonarToken is empty (public project)", async () => {
    const provider = new HttpSonarProvider();
    // Build a fake URL that returns a 200 JSON response
    // We test the Authorization header construction, not actual network
    // Verify the provider builds requests without Authorization when no token
    const requests = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      requests.push({ url, headers: opts?.headers ?? {} });
      // Return a mock 200 response
      return {
        ok: true,
        json: async () => ({ issues: [] }),
      };
    };
    try {
      const result = await provider.fetchIssues({
        sonarBaseUrl: "https://sonarcloud.io",
        sonarProjectKey: "test-project",
        sonarOrg: "test-org",
        sonarToken: "",   // empty token — public project
      });
      assert.ok(Array.isArray(result), "returns array");
      assert.equal(requests.length, 1, "one request made");
      // No Authorization header when token is empty
      assert.ok(!requests[0].headers.Authorization, "no Authorization header for public project");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("sends Bearer authorization when sonarToken is present", async () => {
    const provider = new HttpSonarProvider();
    const requests = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      requests.push({ url, headers: opts?.headers ?? {} });
      return { ok: true, json: async () => ({ issues: [] }) };
    };
    try {
      await provider.fetchIssues({
        sonarBaseUrl: "https://sonarcloud.io",
        sonarProjectKey: "test-project",
        sonarOrg: "test-org",
        sonarToken: "my-secret-token",
      });
      assert.equal(requests[0].headers.Authorization, "Bearer my-secret-token");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
