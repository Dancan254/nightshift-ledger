/**
 * src/pr/publish.mjs — optional PR publication.
 * Idempotent: looks up an existing PR by branch before creating.
 * Never auto-merges. Requires NIGHTSHIFT_PUBLISH=true.
 */
import { spawnSync } from "node:child_process";
import { tool } from "@future-agi/omega-core";
import { loadConfig } from "../config.mjs";
import { journalAppend, journalHas, journalGet } from "../journal.mjs";
import { join } from "node:path";

/**
 * Omega tool definition for the Publish step.
 * Input:  { runId, receipts, verifierResult, reportPaths }
 * Output: { prLinks: string[], skipped: boolean, reason?: string }
 */
export const publishTool = tool({
  name: "publish_step",
  description: "Push branches and open PRs for verified repairs. Requires NIGHTSHIFT_PUBLISH=true.",
  inputSchema: { type: "object", additionalProperties: true },
  execute: async (input) => {
    return runPublish(input);
  },
});

/**
 * Core publish logic, extracted for testability.
 */
export async function runPublish({ runId, receipts, verifierResult, reportPaths }) {
  const config = loadConfig();

  if (!config.publish) {
    return { prLinks: [], skipped: true, reason: "NIGHTSHIFT_PUBLISH not set" };
  }

  if (!verifierResult?.overallPassed) {
    return {
      prLinks: [],
      skipped: true,
      reason: `verification did not pass (gate: ${verifierResult?.gateStatus ?? "NONE"})`,
    };
  }

  const journalPath = join(config.runsDir, runId, "journal.jsonl");
  const prLinks = [];

  for (const receipt of (receipts ?? [])) {
    if (receipt.status !== "success") continue;

    const ikey = `pr:${runId}:${receipt.issueKey}`;
    if (journalHas(journalPath, ikey)) {
      const cached = journalGet(journalPath, ikey, "prUrl");
      if (cached) { prLinks.push(cached); continue; }
    }

    // Push the branch
    const pushResult = spawnSync("git", ["push", "origin", receipt.branchName], {
      cwd: receipt.worktreePath,
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env },
    });

    if (pushResult.status !== 0) {
      journalAppend(journalPath, {
        idempotencyKey: ikey,
        kind: "pr_push_failed",
        issueKey: receipt.issueKey,
        stderr: pushResult.stderr?.slice(0, 1024),
      });
      continue;
    }

    // Look up an existing PR before creating
    const existingPr = findExistingPr(receipt.branchName);
    let prUrl = existingPr;

    if (!prUrl) {
      prUrl = createPr(receipt);
    }

    if (prUrl) {
      prLinks.push(prUrl);
      journalAppend(journalPath, {
        idempotencyKey: ikey,
        kind: "pr_created",
        issueKey: receipt.issueKey,
        branchName: receipt.branchName,
        prUrl,
      });
    }
  }

  return { prLinks, skipped: false };
}

/** Use `gh` to look up an existing PR by branch name. Returns URL or null. */
function findExistingPr(branchName) {
  const r = spawnSync("gh", ["pr", "view", branchName, "--json", "url", "--jq", ".url"], {
    encoding: "utf8",
    timeout: 30_000,
    env: { ...process.env },
  });
  const url = r.stdout?.trim();
  return url && url.startsWith("http") ? url : null;
}

/** Use `gh pr create` to open a new PR. Returns URL or null. */
function createPr(receipt) {
  const title = `fix(nightshift): ${receipt.rule} in ${receipt.issueKey}`;
  const body = [
    `## NightShift Automated Repair`,
    ``,
    `**SonarQube rule:** \`${receipt.rule}\``,
    `**Issue key:** \`${receipt.issueKey}\``,
    `**Tirion session:** \`${receipt.sessionId}\``,
    ``,
    `Changed files:`,
    ...(receipt.changedFiles ?? []).map((f) => `- \`${f}\``),
    ``,
    `---`,
    `> ⚠️ This PR was opened automatically by NightShift Ledger. Do not merge without review.`,
    `> Quality gate and tests verified before publication.`,
  ].join("\n");

  const r = spawnSync("gh", ["pr", "create",
    "--title", title,
    "--body", body,
    "--head", receipt.branchName,
    "--no-maintainer-edit",
  ], {
    cwd: receipt.worktreePath,
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env },
  });

  const url = r.stdout?.trim();
  return url && url.startsWith("http") ? url : null;
}
