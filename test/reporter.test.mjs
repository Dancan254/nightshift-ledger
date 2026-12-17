/**
 * test/reporter.test.mjs — Reporter unit tests.
 * Canned evidence → assert required Markdown sections + HTML structure.
 * Also tests generateReport file output, sanitizeEvidence, and agent notes.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { renderMarkdown } from "../src/report/markdown.mjs";
import { renderHtml } from "../src/report/html.mjs";
import { sanitizeEvidence, generateReport } from "../src/agents/reporter.mjs";

const CANNED_EVIDENCE = {
  runId: "ns-test-run-999",
  startedAt: "2026-12-17T02:00:00.000Z",
  endedAt: "2026-12-17T03:00:00.000Z",
  model: "ollama:gemma3:latest",
  publishEnabled: false,
  issues: [
    { key: "A1", rule: "java:S1481", severity: "MINOR", component: "LedgerService.java", line: 7, message: "unused var", disposition: "ACTIONABLE" },
  ],
  skipped: [
    { key: "A4", rule: "java:S2201", severity: "MAJOR", component: "LedgerService.java", line: 20, message: "unused return", disposition: "SKIPPED" },
  ],
  receipts: [
    {
      issueKey: "A1", rule: "java:S1481", sessionId: "sess-001",
      branchName: "nightshift/repair-A1", worktreePath: "/tmp/wt-A1",
      status: "success", changedFiles: ["LedgerService.java"], durationMs: 4321,
      outcome: { status: "completed" }, error: null, completedAt: "2026-12-17T02:30:00.000Z",
    },
  ],
  verifierResult: {
    runId: "ns-test-run-999",
    verifications: [{
      issueKey: "A1", passed: true, diffLines: 5, diffBounded: true,
      testsPassed: true, testOutput: "1 passed", diffStat: "1 file", reason: "ok",
    }],
    gateStatus: "OK",
    gateConditions: [],
    gatePass: true,
    overallPassed: true,
    verifiedAt: "2026-12-17T02:35:00.000Z",
  },
  prLinks: [],
  crashEvents: [],
  scoutNote: "Scout found 1 actionable issue: unused variable.",
  repairNote: "Repair attempted for A1; Tirion succeeded.",
  verifierNote: "All verifications passed; gate is OK.",
  reporterHandover: "NightShift run complete. All good. Day-shift, the codebase is yours. 🤝",
};

describe("renderMarkdown", () => {
  it("contains all required sections", () => {
    const md = renderMarkdown(CANNED_EVIDENCE);
    const REQUIRED_SECTIONS = [
      "# 🌙 NightShift Ledger",
      "## 1. Run Metadata",
      "## 2. SonarQube Issues",
      "## 3. Repairs",
      "## 4. Verification",
      "## 5. Pull Requests",
      "## 6. Crash / Resume Events",
      "## 7. Failures Needing Human Attention",
      "## 8. Agent Notes",
      "## 9. Night-Shift Handover",
    ];
    for (const section of REQUIRED_SECTIONS) {
      assert.ok(md.includes(section), `missing section: ${section}`);
    }
  });

  it("includes run ID", () => {
    const md = renderMarkdown(CANNED_EVIDENCE);
    assert.ok(md.includes("ns-test-run-999"));
  });

  it("includes SonarQube gate status", () => {
    const md = renderMarkdown(CANNED_EVIDENCE);
    assert.ok(md.includes("OK"));
  });

  it("includes repair receipt session ID", () => {
    const md = renderMarkdown(CANNED_EVIDENCE);
    assert.ok(md.includes("sess-001"));
  });

  it("escapes potentially dangerous content", () => {
    const evilEvidence = {
      ...CANNED_EVIDENCE,
      runId: "<script>alert(1)</script>",
    };
    const md = renderMarkdown(evilEvidence);
    assert.ok(!md.includes("<script>"), "raw script tag should be escaped");
  });

  it("notes publish is disabled when publishEnabled=false", () => {
    const md = renderMarkdown({ ...CANNED_EVIDENCE, publishEnabled: false });
    assert.ok(md.includes("disabled") || md.includes("publish"), "mentions publish state");
  });

  it("includes uptime", () => {
    const md = renderMarkdown(CANNED_EVIDENCE);
    // start=02:00, end=03:00 → 1h uptime
    assert.ok(md.includes("1h"), "includes uptime");
  });

  it("includes agent notes when present", () => {
    const md = renderMarkdown(CANNED_EVIDENCE);
    assert.ok(md.includes("Scout found 1 actionable issue"), "includes scoutNote");
    assert.ok(md.includes("Repair attempted for A1"), "includes repairNote");
    assert.ok(md.includes("All verifications passed"), "includes verifierNote");
  });

  it("includes reporter handover text", () => {
    const md = renderMarkdown(CANNED_EVIDENCE);
    assert.ok(md.includes("NightShift run complete"), "includes reporterHandover");
  });

  it("falls back to generated handover when reporterHandover absent", () => {
    const noHandover = { ...CANNED_EVIDENCE, reporterHandover: undefined };
    const md = renderMarkdown(noHandover);
    assert.ok(md.includes("NightShift processed"), "has fallback handover text");
  });
});

describe("renderHtml", () => {
  it("is well-formed HTML with DOCTYPE", () => {
    const html = renderHtml(CANNED_EVIDENCE);
    assert.ok(html.startsWith("<!DOCTYPE html>"));
    assert.ok(html.includes("</html>"));
  });

  it("contains all required sections as headings", () => {
    const html = renderHtml(CANNED_EVIDENCE);
    assert.ok(html.includes("Run Metadata"));
    assert.ok(html.includes("SonarQube Issues"));
    assert.ok(html.includes("Repairs"));
    assert.ok(html.includes("Verification"));
    assert.ok(html.includes("Pull Requests"));
    assert.ok(html.includes("Crash / Resume Events"));
    assert.ok(html.includes("Agent Notes"));
    assert.ok(html.includes("Night-Shift Handover"));
  });

  it("has no external asset references (CDN-free)", () => {
    const html = renderHtml(CANNED_EVIDENCE);
    assert.ok(!html.includes("cdn."), "no CDN references");
    assert.ok(!html.match(/src="https?:\/\//), "no external src");
    assert.ok(!html.match(/href="https?:\/\//), "no external href");
  });

  it("escapes untrusted run ID content", () => {
    const evilEvidence = {
      ...CANNED_EVIDENCE,
      runId: "<img src=x onerror=alert(1)>",
    };
    const html = renderHtml(evilEvidence);
    assert.ok(!html.includes("<img src=x"), "raw XSS payload not in output");
  });

  it("includes run ID in meta section", () => {
    const html = renderHtml(CANNED_EVIDENCE);
    assert.ok(html.includes("ns-test-run-999"));
  });

  it("includes status badge", () => {
    const html = renderHtml(CANNED_EVIDENCE);
    assert.ok(html.includes("badge-ok") || html.includes("status-pass"));
  });

  it("includes agent notes in HTML", () => {
    const html = renderHtml(CANNED_EVIDENCE);
    assert.ok(html.includes("Scout found 1 actionable issue"), "scoutNote in HTML");
    assert.ok(html.includes("NightShift run complete"), "reporterHandover in HTML");
  });

  it("shows finding decisions and expandable repair evidence", () => {
    const html = renderHtml(CANNED_EVIDENCE);
    assert.ok(html.includes("unused return"), "skipped finding is visible");
    assert.ok(html.includes("Skipped · outside allowlist"), "skip decision is explained");
    assert.ok(html.includes("1 file"), "diff summary is visible");
    assert.ok(html.includes("Test evidence"), "test output is expandable");
  });

  it("does not claim empty verification suites passed", () => {
    const html = renderHtml({
      ...CANNED_EVIDENCE,
      verifierResult: { ...CANNED_EVIDENCE.verifierResult, verifications: [] },
    });
    assert.ok(html.includes("Not run"), "empty checks are labelled not run");
  });

  it("lists failures requiring human attention", () => {
    const html = renderHtml({
      ...CANNED_EVIDENCE,
      verifierResult: {
        ...CANNED_EVIDENCE.verifierResult,
        overallPassed: false,
        verifications: [{ ...CANNED_EVIDENCE.verifierResult.verifications[0], passed: false, testsPassed: false, reason: "tests_failed" }],
      },
    });
    assert.ok(html.includes("Failures Needing Human Attention"));
    assert.ok(html.includes("Verification failed for A1: tests_failed"));
  });

  it("provides accessible navigation and responsive layouts", () => {
    const html = renderHtml(CANNED_EVIDENCE);
    assert.ok(html.includes('class="skip-link"'));
    assert.ok(html.includes('aria-label="Report sections"'));
    assert.ok(html.includes("@media (max-width: 720px)"));
  });

  it("summarizes Maven test results", () => {
    const html = renderHtml({
      ...CANNED_EVIDENCE,
      verifierResult: {
        ...CANNED_EVIDENCE.verifierResult,
        verifications: [{
          ...CANNED_EVIDENCE.verifierResult.verifications[0],
          testOutput: "[INFO] Tests run: 11, Failures: 0, Errors: 0, Skipped: 0",
        }],
      },
    });
    assert.ok(html.includes("11 tests · 0 failures"));
  });
});

describe("sanitizeEvidence", () => {
  it("redacts token values", () => {
    const e = { sonarToken: "secret-abc-123", runId: "run-1" };
    const s = sanitizeEvidence(e);
    assert.equal(s.sonarToken, "[REDACTED]");
    assert.equal(s.runId, "run-1");
  });

  it("redacts password values", () => {
    const e = { password: "hunter2", name: "test" };
    const s = sanitizeEvidence(e);
    assert.equal(s.password, "[REDACTED]");
    assert.equal(s.name, "test");
  });

  it("preserves issueKey", () => {
    const e = { issueKey: "ISSUE-001", sonarToken: "tok" };
    const s = sanitizeEvidence(e);
    assert.equal(s.issueKey, "ISSUE-001", "issueKey must NOT be redacted");
  });

  it("preserves idempotencyKey", () => {
    const e = { idempotencyKey: "repair:run-1:ISSUE-001", sonarToken: "tok" };
    const s = sanitizeEvidence(e);
    assert.equal(s.idempotencyKey, "repair:run-1:ISSUE-001", "idempotencyKey must NOT be redacted");
  });

  it("redacts authorization headers", () => {
    const e = { authorization: "Bearer my-secret-token-here", runId: "x" };
    const s = sanitizeEvidence(e);
    assert.equal(s.authorization, "[REDACTED]");
  });

  it("does not redact short values (length <= 4)", () => {
    const e = { sonarToken: "tok" }; // length 3 — not redacted
    const s = sanitizeEvidence(e);
    assert.equal(s.sonarToken, "tok");
  });
});

describe("renderMarkdown Section 7 failure listing", () => {
  it("lists failed verifications in Section 7 when overallPassed=false even if gate=OK", () => {
    const evidence = {
      ...CANNED_EVIDENCE,
      verifierResult: {
        runId: "ns-test-run-999",
        verifications: [{
          issueKey: "A1", passed: false, diffLines: 10, diffBounded: true,
          testsPassed: false, testOutput: "0 pass", diffStat: "1 file", reason: "tests_failed",
        }],
        gateStatus: "OK",
        gateConditions: [],
        gatePass: true,
        overallPassed: false,
        verifiedAt: "2026-12-17T02:35:00.000Z",
      },
    };
    const md = renderMarkdown(evidence);
    assert.ok(md.includes("## 7. Failures Needing Human Attention"), "Section 7 heading present");
    assert.ok(md.includes("Verification failed for"), "must list the failed verification");
    assert.ok(md.includes("tests_failed"), "must include the failure reason");
    assert.ok(!md.includes("No failures requiring attention"), "must NOT show no-failures text");
  });

  it("shows no-failures text when all verifications pass and overallPassed=true", () => {
    const md = renderMarkdown(CANNED_EVIDENCE); // has overallPassed: true
    assert.ok(md.includes("No failures requiring attention"), "must show no-failures text");
  });

  it("lists gate failure in Section 7 when gate is not OK", () => {
    const evidence = {
      ...CANNED_EVIDENCE,
      verifierResult: {
        ...CANNED_EVIDENCE.verifierResult,
        gateStatus: "ERROR",
        gatePass: false,
        overallPassed: false,
      },
    };
    const md = renderMarkdown(evidence);
    assert.ok(md.includes("SonarQube quality gate is"), "must mention gate failure");
    assert.ok(md.includes("ERROR"), "must include gate status");
  });
});

describe("generateReport", () => {
  it("writes report files to runs/<runId>/ directory", async () => {
    const tmpDir = join(tmpdir(), `ns-reporter-test-${randomBytes(4).toString("hex")}`);
    mkdirSync(tmpDir, { recursive: true });
    process.env.NIGHTSHIFT_RUNS_DIR = tmpDir;

    try {
      const runId = `test-report-run-${Date.now()}`;
      const evidence = {
        ...CANNED_EVIDENCE,
        runId,
        startedAt: new Date().toISOString(),
      };
      const result = await generateReport(evidence);

      assert.ok(result.reportPaths.length >= 2, "at least 2 report paths");
      for (const p of result.reportPaths) {
        assert.ok(existsSync(p), `report file exists: ${p}`);
        // All paths must be under runs/<runId>/
        assert.ok(p.includes(runId), `path includes runId: ${p}`);
      }
      assert.equal(result.outDir, join(tmpDir, runId), "outDir is runs/<runId>/");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.NIGHTSHIFT_RUNS_DIR;
    }
  });

  it("two runs have separate output paths (no collision)", async () => {
    const tmpDir = join(tmpdir(), `ns-reporter-test2-${randomBytes(4).toString("hex")}`);
    mkdirSync(tmpDir, { recursive: true });
    process.env.NIGHTSHIFT_RUNS_DIR = tmpDir;

    try {
      const id1 = `run-${Date.now()}-1`;
      const id2 = `run-${Date.now()}-2`;

      const r1 = await generateReport({ ...CANNED_EVIDENCE, runId: id1, startedAt: new Date().toISOString() });
      const r2 = await generateReport({ ...CANNED_EVIDENCE, runId: id2, startedAt: new Date().toISOString() });

      // The directories must be different
      assert.notEqual(r1.outDir, r2.outDir, "two runs must write to separate directories");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.NIGHTSHIFT_RUNS_DIR;
    }
  });
});
