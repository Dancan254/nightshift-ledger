/**
 * src/workflow.mjs — NightShift Ledger workflow definition.
 *
 * Agent graph:
 *   input
 *   → scout_step (tool: fetch+filter SonarQube)
 *   → scout_agent (agent: narrate findings, produce scoutNote)
 *   → repair_step (tool: run Tirion per issue, using scoutNote as context)
 *   → repair_agent (agent: narrate repairs, produce repairNote)
 *   → verify_step (tool: diff + tests + SQ gate)
 *   → verifier_agent (agent: assess verification, produce verifierNote)
 *   → reporter_agent (agent: draft morning handover message)
 *   → report_step (tool: write HTML+MD reports with agent notes)
 *   → publish_step (tool: open PRs, opt-in)
 *   → output
 *
 * Agent steps make model calls for narration/reasoning over tool evidence.
 * Tool step output is authoritative; agent notes are advisory context.
 *
 * Model: agents use `modelId` from the registered provider.
 * For narration-only agents, tools: [] is correct. No tool calls are made.
 * Recommend a tool-capable local model (e.g. ollama:qwen2.5:3b) if tools are added later.
 */
import {
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agentStep,
  defineWorkflow,
  inputStep,
  outputStep,
  toolStep,
} from "@future-agi/omega-core";

import { scoutTool }   from "./agents/scout.mjs";
import { repairTool }  from "./agents/repair.mjs";
import { verifyTool }  from "./agents/verifier.mjs";
import { reportTool }  from "./agents/reporter.mjs";
import { publishTool } from "./pr/publish.mjs";

/** Model ID used in agent specs — must match a registered provider. */
export const NIGHTSHIFT_MODEL_ID = "nightshift-narration-model";

/**
 * Build the NightShift workflow graph with four model-backed agent steps.
 * @param {object} [opts]
 * @param {string} [opts.modelId] - provider ID for agent steps (default: NIGHTSHIFT_MODEL_ID)
 * @returns {import("@future-agi/omega-core").AgentWorkflow}
 */
export function buildWorkflow({ modelId = NIGHTSHIFT_MODEL_ID } = {}) {
  return defineWorkflow({
    id: "nightshift-ledger",
    name: "NightShift Ledger",
    steps: [
      inputStep(),

      // ── Tool step: Scout — fetch and filter SonarQube issues ──────────────────
      toolStep("scout", "scout_step", {
        arguments: { runId: "{{input.runId}}" },
      }),

      // ── Agent step: Scout — narrate findings for Repair lead ─────────────────
      agentStep("scout_agent", {
        id: "nightshift-scout-agent",
        name: "Scout Agent",
        instructions: `You are the Scout agent in NightShift Ledger. Write a brief analysis note (3-5 sentences) for the Repair Lead.
RULES:
- No preamble, no greeting, no sign-off.
- Use ONLY the issues, skipped, and fetchedAt data provided in this call. Do not invent findings.
- State exact counts: how many actionable issues, which rule IDs, which files.
- If actionable issues is 0, say exactly: "No actionable issues found."
- Do not mention hardware, infrastructure, or any module/file not listed in the input.
- Never speculate about root causes or future work beyond what the evidence shows.`,
        model: modelId,
        tools: [],
      }, {
        inline: true,
        arguments: {
          issues:    "{{nodes.scout.content.issues}}",
          skipped:   "{{nodes.scout.content.skipped}}",
          fetchedAt: "{{nodes.scout.content.fetchedAt}}",
        },
      }),

      // ── Tool step: Repair — run Tirion for each actionable issue ──────────────
      toolStep("repair", "repair_step", {
        arguments: {
          runId:     "{{input.runId}}",
          issues:    "{{nodes.scout.content.issues}}",
          scoutNote: "{{nodes.scout_agent.content}}",
        },
      }),

      // ── Agent step: Repair lead — narrate repairs for Verifier ───────────────
      agentStep("repair_agent", {
        id: "nightshift-repair-agent",
        name: "Repair Lead Agent",
        instructions: `You are the Repair Lead agent in NightShift Ledger. Write a brief handover note (3-5 sentences) for the Verifier.
RULES:
- No preamble, no greeting, no sign-off.
- Use ONLY the receipts provided in this call. Do not invent repairs, files, or outcomes.
- State exact counts: total repairs attempted, succeeded, failed/skipped.
- For each repair, name the exact issue key and final status from the receipt.
- If receipts is empty, say exactly: "No repairs were attempted."
- Do not describe code changes beyond what the receipts record.
- Never mention hardware, infrastructure, or modules not listed in receipts.`,
        model: modelId,
        tools: [],
      }, {
        inline: true,
        arguments: {
          receipts:  "{{nodes.repair.content.receipts}}",
          scoutNote: "{{nodes.scout_agent.content}}",
        },
      }),

      // ── Tool step: Verify — diff + tests + SQ gate ────────────────────────────
      toolStep("verify", "verify_step", {
        arguments: {
          runId:    "{{input.runId}}",
          receipts: "{{nodes.repair.content.receipts}}",
        },
      }),

      // ── Agent step: Verifier — assess verification for Reporter ──────────────
      agentStep("verifier_agent", {
        id: "nightshift-verifier-agent",
        name: "Verifier Agent",
        instructions: `You are the Verifier agent in NightShift Ledger. Write a brief assessment note (3-5 sentences) for the Reporter.
RULES:
- No preamble, no greeting, no sign-off.
- Use ONLY the verifications, gateStatus, and overallPassed data provided in this call.
- State exact values: gateStatus (OK/ERROR/WARN/NONE), overallPassed (true/false).
- For each verification, state the issue key, passed/failed, and diff/test outcome from the data.
- If verifications is empty, say exactly: "No verifications were performed."
- Do not invent test names, file names, or outcomes not present in the input.
- Never mention hardware, infrastructure, or modules not listed in verifications.`,
        model: modelId,
        tools: [],
      }, {
        inline: true,
        arguments: {
          verifications: "{{nodes.verify.content.verifications}}",
          gateStatus:    "{{nodes.verify.content.gateStatus}}",
          overallPassed: "{{nodes.verify.content.overallPassed}}",
          repairNote:    "{{nodes.repair_agent.content}}",
        },
      }),

      // ── Agent step: Reporter — draft morning handover ─────────────────────────
      agentStep("reporter_agent", {
        id: "nightshift-reporter-agent",
        name: "Reporter Agent",
        instructions: `You are the Reporter agent in NightShift Ledger. Draft the morning handover message (3-5 sentences) for the day-shift team. This message appears verbatim in Section 9 of the morning report.
RULES:
- No preamble, no greeting, no sign-off beyond the final handover line.
- Use ONLY the scoutNote, repairNote, verifierNote, gateStatus, and overallPassed provided in this call.
- State exact counts and statuses from those notes. Do not inflate or invent results.
- If the notes say no issues were found, report that accurately — do not describe phantom repairs.
- End with a single friendly handover line (e.g., "Day-shift, the codebase is yours. 🤝").
- Note: your output is labelled "model-generated" in the report; deterministic tables are authoritative.`,
        model: modelId,
        tools: [],
      }, {
        inline: true,
        arguments: {
          scoutNote:    "{{nodes.scout_agent.content}}",
          repairNote:   "{{nodes.repair_agent.content}}",
          verifierNote: "{{nodes.verifier_agent.content}}",
          gateStatus:   "{{nodes.verify.content.gateStatus}}",
          overallPassed:"{{nodes.verify.content.overallPassed}}",
        },
      }),

      // ── Tool step: Report — generate HTML + Markdown reports ─────────────────
      toolStep("report", "report_step", {
        arguments: {
          runId:            "{{input.runId}}",
          startedAt:        "{{input.startedAt}}",
          issues:           "{{nodes.scout.content.issues}}",
          skipped:          "{{nodes.scout.content.skipped}}",
          receipts:         "{{nodes.repair.content.receipts}}",
          verifierResult:   "{{nodes.verify.content}}",
          crashEvents:      "{{input.crashEvents}}",
          scoutNote:        "{{nodes.scout_agent.content}}",
          repairNote:       "{{nodes.repair_agent.content}}",
          verifierNote:     "{{nodes.verifier_agent.content}}",
          reporterHandover: "{{nodes.reporter_agent.content}}",
        },
      }),

      // ── Tool step: Publish — open PRs (opt-in, gated on verifier pass) ────────
      toolStep("publish", "publish_step", {
        arguments: {
          runId:          "{{input.runId}}",
          receipts:       "{{nodes.repair.content.receipts}}",
          verifierResult: "{{nodes.verify.content}}",
          reportPaths:    "{{nodes.report.content.reportPaths}}",
        },
      }),

      outputStep("done", { inputFrom: "nodes.report.content" }),
    ],
  }).workflow;
}

/**
 * Build the Omega runtime with all tool and model registrations.
 * The model provider must be registered so agent steps can make model calls.
 *
 * @param {object} opts
 * @param {object} opts.model - Omega model provider (real or scripted); must have `id` matching
 *                              the `modelId` used in agent specs.
 * @returns {{ runtime: OmegaRuntime, workflow: AgentWorkflow }}
 */
export function buildRuntime({ model }) {
  const tools = new ToolRegistry();
  tools.register(scoutTool);
  tools.register(repairTool);
  tools.register(verifyTool);
  tools.register(reportTool);
  tools.register(publishTool);

  const providers = new ProviderRegistry().register(model);
  const runtime = new OmegaRuntime({ tools, providers });

  // Build workflow using the registered model's ID so agent specs reference the right provider
  const workflow = buildWorkflow({ modelId: model.id });

  return { runtime, workflow };
}
