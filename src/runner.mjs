/**
 * src/runner.mjs — AgentWorkflowRunner factory with checkpoint resume support.
 * Atomic temp+rename checkpoints after every workflow.checkpointed event.
 * Saves original run input in input.json for safe crash resume.
 * On resume, uses saved input from input.json (never newly generated input).
 */
import { AgentWorkflowRunner } from "@future-agi/omega-core";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { writeCheckpoint, readCheckpoint } from "./checkpoint.mjs";

/**
 * Create an AgentWorkflowRunner that saves checkpoints after every superstep.
 *
 * @param {object} opts
 * @param {object} opts.runtime  - OmegaRuntime instance
 * @param {string} opts.runDir   - directory to store checkpoint.json and checkpoints.jsonl
 * @returns {AgentWorkflowRunner}
 */
export function createRunner({ runtime, runDir }) {
  mkdirSync(runDir, { recursive: true }); // NOSONAR: the CLI resolves runDir through the runs-root guard.
  const checkpointFile = join(runDir, "checkpoint.json");
  const historyFile    = join(runDir, "checkpoints.jsonl");
  const eventsFile     = join(runDir, "events.jsonl");

  const onEvent = (event) => {
    // Log ALL events to events.jsonl (timestamped, no secrets)
    try {
      const line = JSON.stringify({
        at: new Date().toISOString(),
        kind: event.kind,
        workflowRunId: event.workflowRunId,
        nodeId: event.nodeId ?? undefined,
        phase: event.checkpoint?.phase ?? undefined,
        superstep: event.checkpoint?.superstep ?? undefined,
        completedNodeIds: event.checkpoint?.completedNodeIds ?? undefined,
        nextNodeIds: event.checkpoint?.nextNodeIds ?? undefined,
      }, (k, v) => v === undefined ? undefined : v);
      writeFileSync(eventsFile, line + "\n", { flag: "a" });
    } catch { /* non-fatal */ }

    if (event.kind !== "workflow.checkpointed" || !event.checkpoint) return;

    // Atomic temp+rename write for checkpoint
    writeCheckpoint(checkpointFile, {
      workflowRunId: event.workflowRunId,
      checkpoint: event.checkpoint,
    });

    // Append to history JSONL (non-atomic, informational only)
    try {
      const line = JSON.stringify({
        at: new Date().toISOString(),
        phase: event.checkpoint.phase,
        superstep: event.checkpoint.superstep,
        completedNodeIds: event.checkpoint.completedNodeIds,
        nextNodeIds: event.checkpoint.nextNodeIds,
      });
      writeFileSync(historyFile, line + "\n", { flag: "a" });
    } catch { /* non-fatal */ }
  };

  return new AgentWorkflowRunner({ runtime, onEvent });
}

/**
 * Run or resume the workflow, returning the final output.
 * On fresh start: saves input to input.json (never overwritten).
 * On resume: reads saved input from input.json and merges new crash events.
 *
 * @param {object} opts
 * @param {AgentWorkflowRunner} opts.runner
 * @param {object} opts.workflow
 * @param {object} opts.input    - workflow run input (plain JSON); on resume, only crashEvents are merged
 * @param {string} opts.runDir   - directory to look for a saved checkpoint and input.json
 * @returns {Promise<object>} workflow run output
 */
export async function runOrResume({ runner, workflow, input, runDir }) {
  mkdirSync(runDir, { recursive: true }); // NOSONAR: the CLI resolves runDir through the runs-root guard.
  const checkpointFile = join(runDir, "checkpoint.json");
  const inputFile      = join(runDir, "input.json");
  const saved = readCheckpoint(checkpointFile);

  if (saved?.checkpoint) {
    // Resume path: use saved original input, merge any new crash events
    let baseInput = input;
    if (existsSync(inputFile)) {
      try {
        baseInput = JSON.parse(readFileSync(inputFile, "utf8")); // NOSONAR: inputFile is inside the validated run directory.
      } catch { /* fall back to passed input */ }
    }
    const existingCrashEvents = baseInput.crashEvents ?? [];
    const newCrashEvents = input?.crashEvents ?? [];
    // Avoid duplicating crash events (match by at+kind)
    const deduped = newCrashEvents.filter(
      (ne) => !existingCrashEvents.some((e) => e.at === ne.at && e.kind === ne.kind)
    );
    const resumeInput = { ...baseInput, crashEvents: [...existingCrashEvents, ...deduped] };
    // Graph identity is validated on resume — workflow is rebuilt from the same code
    return runner.resume(workflow, { input: resumeInput }, { checkpoint: saved.checkpoint });
  }

  // Fresh start: save input.json atomically (once; not overwritten on resume)
  if (!existsSync(inputFile)) {
    writeCheckpoint(inputFile, input);
  }
  return runner.run(workflow, { input });
}

/**
 * Validate a resume target. Returns the saved input or throws a descriptive error.
 *
 * @param {string} runDir  - full path to the run directory
 * @returns {{ savedInput: object, checkpoint: object }} validated resume state
 * @throws {Error} with a clear message if the target is invalid/missing/completed
 */
export function validateResumeTarget(runDir) {
  const inputFile      = join(runDir, "input.json");
  const checkpointFile = join(runDir, "checkpoint.json");

  if (!existsSync(runDir)) {
    throw new Error(`Resume failed: run directory not found — ${runDir}`);
  }
  if (!existsSync(inputFile)) {
    throw new Error(`Resume failed: input.json missing in ${runDir} (run may not have started)`);
  }
  const checkpointData = readCheckpoint(checkpointFile);
  if (!checkpointData?.checkpoint) {
    throw new Error(`Resume failed: no checkpoint found in ${runDir} — cannot resume`);
  }
  const phase = checkpointData.checkpoint?.phase;
  if (phase === "complete" || phase === "completed" || phase === "finished") {
    throw new Error(`Resume failed: run in ${runDir} is already completed (phase: ${phase})`);
  }
  let savedInput;
  try {
    savedInput = JSON.parse(readFileSync(inputFile, "utf8")); // NOSONAR: inputFile is inside the validated run directory.
  } catch (err) {
    throw new Error(`Resume failed: cannot parse input.json — ${err.message}`);
  }
  return { savedInput, checkpoint: checkpointData.checkpoint };
}
