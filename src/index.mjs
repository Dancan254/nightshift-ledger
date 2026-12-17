#!/usr/bin/env node
/**
 * src/index.mjs — `npm run shift` entry point.
 *
 * Usage:
 *   node src/index.mjs [--duration <Nh|Nm|N>] [--no-publish]
 *   node src/index.mjs --resume <runId>
 *
 * --resume <runId>
 *   Reopen runs/<runId>/checkpoint.json, restore the original input from input.json,
 *   append a truthful crash/resume event, and continue the unfinished workflow.
 *   Rejects a missing, invalid, or already-completed resume target.
 *
 * --duration <Nh|Nm|N>
 *   Run maintenance cycles for the requested wall-clock duration.
 *   At the end, an aggregate morning report is generated.
 *
 * Event log: each run writes runs/<runId>/events.jsonl (timestamped, no secrets).
 * Shift log: runs/shift-<id>.log captures cycles, heartbeats, errors, and final duration.
 */
import { join } from "node:path";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadConfig } from "./config.mjs";
import { createNarrationModel } from "./models/claude-code.mjs";
import { buildRuntime } from "./workflow.mjs";
import { createRunner, runOrResume, validateResumeTarget } from "./runner.mjs";
import { generateReport } from "./agents/reporter.mjs";
import { resolveRunDirectory } from "./run-paths.mjs";

// ── CLI argument parsing ──────────────────────────────────────────────────────

const argv = process.argv.slice(2);

function getArg(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function hasFlag(name) {
  return argv.includes(name);
}

function parseDuration(str) {
  if (!str) return 0;
  const num = Number.parseFloat(str);
  if (str.endsWith("h")) return num * 3_600_000;
  if (str.endsWith("m")) return num * 60_000;
  return num * 1_000;
}

const resumeArg   = getArg("--resume");
const durationArg = getArg("--duration");
const durationMs  = durationArg ? parseDuration(durationArg) : 0;
const noPublish   = hasFlag("--no-publish");

// ── Configuration ─────────────────────────────────────────────────────────────

const config = loadConfig();
if (noPublish) Object.assign(config, { publish: false });

const runsDir = config.runsDir;
mkdirSync(runsDir, { recursive: true });

// ── Shift log setup ───────────────────────────────────────────────────────────

const shiftId  = `shift-${Date.now()}`;
const shiftLog = join(runsDir, `${shiftId}.log`);

function shiftLog_write(level, msg) {
  const line = `${new Date().toISOString()} [${level}] ${msg}`;
  console.log(line);
  try { appendFileSync(shiftLog, line + "\n"); } catch { /* non-fatal */ }
}

// ── --resume mode ─────────────────────────────────────────────────────────────

if (resumeArg) {
  const runDir = resolveRunDirectory(runsDir, resumeArg);

  let savedInput, checkpoint;
  try {
    ({ savedInput, checkpoint } = validateResumeTarget(runDir));
  } catch (err) {
    console.error(`\n❌ ${err.message}`);
    process.exit(1);
  }

  shiftLog_write("INFO", `Resuming run ${resumeArg}`);

  const crashEvent = {
    kind: "crash_resume",
    at:   new Date().toISOString(),
    detail: "resumed via --resume CLI",
  };

  const model = await createNarrationModel(config);
  const { runtime, workflow } = buildRuntime({ model });
  const runner = createRunner({ runtime, runDir });

  try {
    const result = await runOrResume({
      runner,
      workflow,
      input: { crashEvents: [crashEvent] }, // base input from input.json; crash event merged in runOrResume
      runDir,
    });

    if (result.status === "succeeded") {
      shiftLog_write("INFO", `Resume ${resumeArg} succeeded: ${result.output?.summary ?? "done"}`);
      process.exit(0);
    } else {
      shiftLog_write("WARN", `Resume ${resumeArg} ended with status: ${result.status}`);
      process.exit(1);
    }
  } catch (err) {
    shiftLog_write("ERROR", `Resume ${resumeArg} failed: ${err.message}`);
    process.exit(1);
  }
}

// ── Main shift loop ───────────────────────────────────────────────────────────

const startedAt = new Date().toISOString();

shiftLog_write("INFO", `NightShift Ledger starting — model: ${config.model}, publish: ${config.publish}`);
if (durationMs > 0) {
  shiftLog_write("INFO", `Duration: ${durationArg} (${Math.round(durationMs / 1000)}s)`);
} else {
  shiftLog_write("INFO", "Single-cycle mode (no --duration): will run exactly one cycle.");
}

// Graceful shutdown flag
let stopping = false;
process.on("SIGTERM", () => {
  shiftLog_write("INFO", "SIGTERM received — completing current cycle then stopping.");
  stopping = true;
});
process.on("SIGINT", () => {
  shiftLog_write("INFO", "SIGINT received — completing current cycle then stopping.");
  stopping = true;
});

const deadline = durationMs > 0 ? Date.now() + durationMs : Infinity;
let cycleNumber = 0;
const cycleRunIds = [];

while (Date.now() < deadline && !stopping) {
  cycleNumber++;
  const runId  = `ns-${Date.now()}-${cycleNumber}`;
  const runDir = resolveRunDirectory(runsDir, runId);
  cycleRunIds.push(runId);
  mkdirSync(runDir, { recursive: true });

  shiftLog_write("INFO", `Cycle ${cycleNumber} — run ${runId}`);

  try {
    const model = await createNarrationModel(config);
    const { runtime, workflow } = buildRuntime({ model });
    const runner = createRunner({ runtime, runDir });

    const result = await runOrResume({
      runner,
      workflow,
      input: { runId, startedAt, crashEvents: [] },
      runDir,
    });

    if (result.status === "succeeded") {
      const output = result.output ?? {};
      shiftLog_write("INFO", `Cycle ${cycleNumber} done: ${output.summary ?? "completed"}`);
    } else {
      shiftLog_write("WARN", `Cycle ${cycleNumber} ended with status: ${result.status}`);
    }
  } catch (err) {
    shiftLog_write("ERROR", `Cycle ${cycleNumber} failed: ${err.message}`);
  }

  // Single-cycle mode: exactly one cycle then exit (no idle heartbeat)
  if (durationMs === 0) break;

  // Heartbeat + idle wait if more cycles remain
  if (Date.now() < deadline && !stopping) {
    const remaining = deadline - Date.now();
    const waitMs = Math.min(config.pollIntervalMs, remaining);
    if (waitMs > 5000) {
      shiftLog_write("INFO", `Idle — next cycle in ${Math.round(waitMs / 1000)}s. Deadline in ${Math.round(remaining / 1000)}s.`);
      const heartbeatInterval = 30_000;
      let waited = 0;
      while (waited < waitMs && !stopping && Date.now() < deadline) {
        const step = Math.min(heartbeatInterval, waitMs - waited);
        await sleep(step);
        waited += step;
        if (waited < waitMs && !stopping) {
          shiftLog_write("HEARTBEAT", `${Math.round((deadline - Date.now()) / 1000)}s remaining`);
        }
      }
    }
  }
}

const endedAt     = new Date().toISOString();
const durationTotal = Date.now() - new Date(startedAt).getTime();
shiftLog_write("INFO", `NightShift shift ended after ${cycleNumber} cycle(s). Duration: ${formatDuration(durationTotal)}`);

// ── Aggregate morning report (multi-cycle shifts) ─────────────────────────────

if (cycleNumber > 1 && cycleRunIds.length > 0) {
  try {
    await generateAggregateReport({ cycleRunIds, startedAt, endedAt, runsDir, config, shiftId });
    shiftLog_write("INFO", `Aggregate morning report written for ${cycleNumber} cycles.`);
  } catch (err) {
    shiftLog_write("WARN", `Aggregate report failed: ${err.message}`);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatDuration(ms) {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1_000);
  return [h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(" ");
}

/**
 * Generate an aggregate morning report for a multi-cycle shift.
 * Writes to runs/<shiftId>/report.md, report.html, evidence.json.
 * Preserves all individual cycle reports.
 */
async function generateAggregateReport({ cycleRunIds, startedAt, endedAt, runsDir, config, shiftId }) {
  // Collect evidence from all cycles
  const cycleEvidences = [];
  for (const runId of cycleRunIds) {
    const evidencePath = join(runsDir, runId, "evidence.json");
    if (existsSync(evidencePath)) {
      try {
        const ev = JSON.parse(readFileSync(evidencePath, "utf8"));
        cycleEvidences.push(ev);
      } catch { /* skip unreadable */ }
    }
  }

  const allIssues   = cycleEvidences.flatMap((e) => e.issues   ?? []);
  const allReceipts = cycleEvidences.flatMap((e) => e.receipts ?? []);
  const allCrashes  = cycleEvidences.flatMap((e) => e.crashEvents ?? []);

  // Last gate status wins
  const lastEvidence = cycleEvidences[cycleEvidences.length - 1] ?? {};
  const gateStatus   = lastEvidence.verifierResult?.gateStatus ?? "NONE";

  const cycleLinks = cycleRunIds.map((id) => `runs/${id}/report.md`);

  const aggregateInput = {
    runId:        shiftId,
    startedAt,
    endedAt,
    issues:       allIssues,
    skipped:      cycleEvidences.flatMap((e) => e.skipped ?? []),
    receipts:     allReceipts,
    verifierResult: { ...lastEvidence.verifierResult, gateStatus },
    crashEvents:  allCrashes,
    prLinks:      cycleEvidences.flatMap((e) => e.prLinks ?? []),
    cycleCount:   cycleRunIds.length,
    cycleLinks,
    isAggregate:  true,
    reporterHandover: `NightShift shift complete. ${cycleRunIds.length} cycles ran from ${startedAt} to ${endedAt}. `
      + `Total repairs attempted: ${allReceipts.length}, succeeded: ${allReceipts.filter((r) => r.status === "success").length}. `
      + `Final SonarQube gate: ${gateStatus}. `
      + `See individual cycle reports: ${cycleLinks.join(", ")}. Day-shift, all yours. 🤝`,
  };

  // Override runsDir env so generateReport writes to the shift dir
  process.env.NIGHTSHIFT_RUNS_DIR = runsDir;
  await generateReport(aggregateInput);
}
