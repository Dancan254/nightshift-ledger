/**
 * test/helpers/crash-child.mjs — Child process for crash/resume test.
 * Spawned by crash.test.mjs, runs the workflow with a hanging step, and signals when
 * it reaches the checkpoint so the parent can SIGKILL it.
 *
 * This is a TEST DOUBLE ONLY. Never used in production.
 */
import { mkdirSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import {
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  tool,
} from "@future-agi/omega-core";
import { scriptedModel } from "@future-agi/omega-core/testing";
import { scoutTool } from "../../src/agents/scout.mjs";
import { reportTool } from "../../src/agents/reporter.mjs";
import { publishTool } from "../../src/pr/publish.mjs";
import { createRunner, runOrResume } from "../../src/runner.mjs";
import { buildWorkflow } from "../../src/workflow.mjs";
import { resolveRunDirectory } from "../../src/run-paths.mjs";

const dirArg = process.argv[2];
const expectedRoot = process.env.NIGHTSHIFT_TEST_ROOT;
if (!dirArg || !expectedRoot || realpathSync(resolve(dirArg)) !== realpathSync(resolve(expectedRoot))) {
  throw new Error("Crash test directory does not match the parent-assigned test root");
}
const dir = realpathSync(resolve(dirArg));

// Create a run dir
const runId = `ns-${Date.now()}-crash`;
const runDir = resolveRunDirectory(dir, runId);
mkdirSync(runDir, { recursive: true }); // NOSONAR: the parent-assigned realpath and allowlisted run ID are validated above.

// Echo scout double (using fixture)
const echoRepair = tool({
  name: "repair_step",
  description: "crash child repair double — signals CRASH_CHECKPOINT_REACHED then hangs",
  inputSchema: { type: "object", additionalProperties: true },
  execute: async ({ runId, issues }) => {
    // Signal parent that we've reached the step (parent will SIGKILL us here)
    console.log("CRASH_CHECKPOINT_REACHED");
    process.stdout.write("CRASH_CHECKPOINT_REACHED\n");
    // Hang until SIGKILL
    await new Promise(() => {}); // never resolves
  },
});

const echoVerify = tool({
  name: "verify_step",
  description: "crash child verify double",
  inputSchema: { type: "object", additionalProperties: true },
  execute: async ({ runId, receipts }) => ({
    runId,
    verifications: [],
    gateStatus: "OK",
    gateConditions: [],
    gatePass: true,
    overallPassed: true,
    verifiedAt: new Date().toISOString(),
  }),
});

const MODEL_ID = "crash-child-model";
// 4 turns for 4 agent steps (scout may complete before crash)
const model = scriptedModel({
  id: MODEL_ID,
  turns: [
    "Scout: found issues.",
    "Repair: attempting...",
    "Verifier: checking.",
    "Reporter: done.",
  ],
});
const tools = new ToolRegistry();
tools.register(scoutTool);
tools.register(echoRepair);
tools.register(echoVerify);
tools.register(reportTool);
tools.register(publishTool);

const providers = new ProviderRegistry().register(model);
const runtime = new OmegaRuntime({ tools, providers });
const workflow = buildWorkflow({ modelId: MODEL_ID });

const runner = createRunner({ runtime, runDir });

try {
  await runOrResume({
    runner,
    workflow,
    input: { runId, startedAt: new Date().toISOString(), crashEvents: [] },
    runDir,
  });
} catch (err) {
  console.error(`crash-child error: ${err.message}`);
  process.exit(1);
}
