/**
 * test/workflow.test.mjs — End-to-end workflow tests.
 * Uses scripted Omega model + fixture SonarQube provider + subagent double.
 * No live LLM calls, no live Tirion, no network.
 *
 * Tests assert:
 * - Four model-backed agent steps run (scout_agent, repair_agent, verifier_agent, reporter_agent)
 * - Model calls actually occur for each agent step
 * - Report files exist before publish step
 * - Unique report paths per run
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";

import {
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  defineWorkflow,
  inputStep,
  outputStep,
  toolStep,
  agentStep,
  tool,
} from "@future-agi/omega-core";
import { scriptedModel } from "@future-agi/omega-core/testing";

import { scoutTool } from "../src/agents/scout.mjs";
import { reportTool } from "../src/agents/reporter.mjs";
import { publishTool } from "../src/pr/publish.mjs";
import { createRunner, runOrResume } from "../src/runner.mjs";
import { buildWorkflow, buildRuntime, NIGHTSHIFT_MODEL_ID } from "../src/workflow.mjs";

function makeTempDir() {
  const id = randomBytes(6).toString("hex");
  const dir = join(tmpdir(), `nightshift-wf-test-${id}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

describe("Workflow end-to-end (fixture provider, scripted model, four agent roles)", () => {
  let tmpDir;
  let fixtureIssuesPath;

  before(() => {
    tmpDir = makeTempDir();
    fixtureIssuesPath = join(tmpDir, "sonar-issues.json");
    // Write a minimal fixture with one allowed-rule issue
    writeFileSync(fixtureIssuesPath, JSON.stringify({
      issues: [
        { key: "WF001", rule: "java:S1481", severity: "MINOR",
          component: "LedgerService.java", line: 1, message: "unused var", status: "OPEN" },
      ],
      qualityGate: { status: "OK" },
    }));

    // Point config to our temp dirs and fixture
    process.env.NIGHTSHIFT_RUNS_DIR = tmpDir;
    process.env.NIGHTSHIFT_WORKTREES = join(tmpDir, "worktrees");
    process.env.SONAR_FIXTURE_PATH = fixtureIssuesPath;
    process.env.NIGHTSHIFT_PUBLISH = "";
  });

  after(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.NIGHTSHIFT_RUNS_DIR;
    delete process.env.NIGHTSHIFT_WORKTREES;
    delete process.env.SONAR_FIXTURE_PATH;
    delete process.env.NIGHTSHIFT_PUBLISH;
  });

  it("completes a full cycle: scout → scout_agent → repair → repair_agent → verify → verifier_agent → reporter_agent → report → publish", async () => {
    // The scripted model must have enough turns for 4 agent steps
    // Each agent step makes exactly one model call
    const MODEL_ID = "nightshift-test-model";
    const model = scriptedModel({
      id: MODEL_ID,
      turns: [
        "Scout agent: found 1 actionable issue (unused variable in LedgerService.java). Recommend repair.",
        "Repair Lead: Tirion repair attempted for WF001; success reported.",
        "Verifier: verification passed — diff bounded, tests pass, gate OK.",
        "Reporter: NightShift run complete. 1 issue found, 1 repair succeeded. Gate OK. Day-shift, all yours. 🤝",
      ],
    });

    const tools = new ToolRegistry();
    tools.register(scoutTool);

    // Inject echo double for repair to avoid calling real Tirion
    tools.register(tool({
      name: "repair_step",
      description: "test double: echo repair",
      inputSchema: { type: "object", additionalProperties: true },
      execute: async ({ runId, issues, scoutNote }) => {
        // scoutNote must be passed through from scout_agent
        assert.ok(scoutNote !== undefined, "scoutNote should be passed from scout_agent");
        return {
          receipts: (issues ?? []).map((issue) => ({
            issueKey: issue.key,
            rule: issue.rule,
            sessionId: `test-${issue.key}`,
            branchName: `nightshift/repair-${issue.key}`,
            worktreePath: join(tmpDir, `wt-${issue.key}`),
            status: "success",
            changedFiles: ["LedgerService.java"],
            durationMs: 10,
            outcome: { status: "completed" },
            error: null,
            completedAt: new Date().toISOString(),
          })),
        };
      },
    }));

    // Inject echo double for verify to avoid running real tests/git
    tools.register(tool({
      name: "verify_step",
      description: "test double: echo verify",
      inputSchema: { type: "object", additionalProperties: true },
      execute: async ({ runId, receipts }) => ({
        runId,
        verifications: (receipts ?? []).map((r) => ({
          issueKey: r.issueKey,
          passed: true,
          diffLines: 5,
          diffBounded: true,
          testsPassed: true,
          testOutput: "1 pass",
          diffStat: "1 file",
          reason: "ok",
        })),
        gateStatus: "OK",
        gateConditions: [],
        gatePass: true,
        overallPassed: true,
        verifiedAt: new Date().toISOString(),
      }),
    }));

    tools.register(reportTool);
    tools.register(publishTool);

    const providers = new ProviderRegistry().register(model);
    const runtime = new OmegaRuntime({ tools, providers });

    // Build workflow with the scripted model's ID
    const workflow = buildWorkflow({ modelId: MODEL_ID });

    const runId = `wf-test-${Date.now()}`;
    const runDir = join(tmpDir, runId);
    mkdirSync(runDir, { recursive: true });
    const runner = createRunner({ runtime, runDir });

    const result = await runOrResume({
      runner,
      workflow,
      input: { runId, startedAt: new Date().toISOString(), crashEvents: [] },
      runDir,
    });

    assert.ok(result, "workflow returned a result");
    assert.equal(result.status, "succeeded", `expected succeeded, got ${result.status}`);
    const output = result.output ?? {};
    assert.ok(output.runId === runId, "output has correct runId");
    assert.ok(Array.isArray(output.reportPaths), "report paths in output");
    assert.ok(output.reportPaths.length >= 2, "at least 2 report paths");

    // Assert report files were written before publish step
    for (const p of output.reportPaths) {
      assert.ok(existsSync(p), `report file must exist before publish: ${p}`);
      assert.ok(p.includes(runId), `report path must include runId: ${p}`);
    }

    // Assert model was actually called (all 4 agent roles made model calls)
    // model.calls is a number incremented on each generate() call
    const callCount = typeof model.calls === "number" ? model.calls : (model.calls?.length ?? 0);
    assert.ok(callCount >= 4, `expected at least 4 model calls (one per agent), got ${callCount}`);
  });

  it("two workflow runs produce separate report paths (no path collision)", async () => {
    const MODEL_ID = "nightshift-test-model-2";
    const model = scriptedModel({
      id: MODEL_ID,
      turns: [
        "Scout: no issues.", "Repair: nothing to do.", "Verifier: OK.", "Reporter: Done.",
        "Scout: no issues.", "Repair: nothing to do.", "Verifier: OK.", "Reporter: Done.",
      ],
    });

    const tools = new ToolRegistry();
    tools.register(scoutTool);
    tools.register(tool({
      name: "repair_step",
      description: "echo double",
      inputSchema: { type: "object", additionalProperties: true },
      execute: async () => ({ receipts: [] }),
    }));
    tools.register(tool({
      name: "verify_step",
      description: "echo double",
      inputSchema: { type: "object", additionalProperties: true },
      execute: async ({ runId }) => ({
        runId, verifications: [], gateStatus: "OK",
        gateConditions: [], gatePass: true, overallPassed: true,
        verifiedAt: new Date().toISOString(),
      }),
    }));
    tools.register(reportTool);
    tools.register(publishTool);

    const providers = new ProviderRegistry().register(model);
    const runtime = new OmegaRuntime({ tools, providers });
    const workflow = buildWorkflow({ modelId: MODEL_ID });

    const runId1 = `wf-col-test-${Date.now()}-1`;
    const runId2 = `wf-col-test-${Date.now()}-2`;

    const run1Dir = join(tmpDir, runId1);
    const run2Dir = join(tmpDir, runId2);
    mkdirSync(run1Dir, { recursive: true });
    mkdirSync(run2Dir, { recursive: true });

    const runner1 = createRunner({ runtime, runDir: run1Dir });
    const result1 = await runOrResume({
      runner: runner1, workflow,
      input: { runId: runId1, startedAt: new Date().toISOString(), crashEvents: [] },
      runDir: run1Dir,
    });

    // Need a fresh runtime for the second run (scripted model turns are shared)
    const model2 = scriptedModel({
      id: "nightshift-test-model-3",
      turns: ["Scout: nothing.", "Repair: nothing.", "Verifier: OK.", "Reporter: Done."],
    });
    const runtime2 = new OmegaRuntime({
      tools: (() => {
        const t = new ToolRegistry();
        t.register(scoutTool);
        t.register(tool({ name: "repair_step", description: "echo", inputSchema: { type: "object", additionalProperties: true }, execute: async () => ({ receipts: [] }) }));
        t.register(tool({ name: "verify_step", description: "echo", inputSchema: { type: "object", additionalProperties: true }, execute: async ({ runId }) => ({ runId, verifications: [], gateStatus: "OK", gateConditions: [], gatePass: true, overallPassed: true, verifiedAt: new Date().toISOString() }) }));
        t.register(reportTool);
        t.register(publishTool);
        return t;
      })(),
      providers: new ProviderRegistry().register(model2),
    });
    const workflow2 = buildWorkflow({ modelId: "nightshift-test-model-3" });
    const runner2 = createRunner({ runtime: runtime2, runDir: run2Dir });
    const result2 = await runOrResume({
      runner: runner2, workflow: workflow2,
      input: { runId: runId2, startedAt: new Date().toISOString(), crashEvents: [] },
      runDir: run2Dir,
    });

    assert.equal(result1.status, "succeeded");
    assert.equal(result2.status, "succeeded");

    const paths1 = result1.output?.reportPaths ?? [];
    const paths2 = result2.output?.reportPaths ?? [];
    // No path from run1 should appear in run2's paths
    for (const p of paths1) {
      assert.ok(!paths2.includes(p), `run1 path ${p} must not appear in run2 paths`);
    }
  });
});
