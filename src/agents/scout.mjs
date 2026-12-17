/**
 * src/agents/scout.mjs — Scout agent tool.
 * Fetches SonarQube issues, filters by allowlist, emits IssueRecord[].
 */
import { tool } from "@future-agi/omega-core";
import { loadConfig } from "../config.mjs";
import { getSonarProvider } from "../sonar/provider.mjs";

/** Only these rule IDs are acted on. All others are SKIPPED. */
export const ALLOWED_RULE_IDS = new Set([
  "javascript:S1481",  // unused local variable
  "javascript:S1854",  // useless assignment
  "javascript:S3504",  // no var
  "javascript:S1128",  // unused import
  "javascript:S6582",  // prefer optional chaining (non-breaking)
]);

/**
 * Filter raw SonarQube issues into actionable and skipped records.
 * @param {object[]} rawIssues
 * @returns {{ actionable: object[], skipped: object[] }}
 */
export function filterIssues(rawIssues) {
  const actionable = [];
  const skipped = [];
  for (const issue of rawIssues) {
    const record = {
      key:        issue.key,
      rule:       issue.rule,
      severity:   issue.severity,
      component:  issue.component,
      line:       issue.line,
      message:    issue.message,
      status:     issue.status,
      _fixture:   issue._fixture ?? false,
    };
    if (ALLOWED_RULE_IDS.has(issue.rule)) {
      actionable.push({ ...record, disposition: "ACTIONABLE" });
    } else {
      skipped.push({ ...record, disposition: "SKIPPED" });
    }
  }
  return { actionable, skipped };
}

/**
 * Omega tool definition for the Scout step.
 * Input: { runId: string }
 * Output: { issues: IssueRecord[], skipped: IssueRecord[], fetchedAt: string }
 */
export const scoutTool = tool({
  name: "scout_step",
  description: "Fetch SonarQube issues and filter by the maintenance allowlist.",
  inputSchema: { runId: { type: "string" } },
  execute: async ({ runId }) => {
    const config = loadConfig();
    const provider = await getSonarProvider(config);
    const raw = await provider.fetchIssues(config);
    const { actionable, skipped } = filterIssues(raw);
    return {
      runId,
      issues: actionable,
      skipped,
      fetchedAt: new Date().toISOString(),
    };
  },
});
