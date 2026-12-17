#!/usr/bin/env node
/**
 * src/report/cli.mjs — `npm run report` entry point.
 * Regenerates HTML + Markdown reports from an existing run's evidence.json.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { renderMarkdown } from "./markdown.mjs";
import { renderHtml } from "./html.mjs";

const args = process.argv.slice(2);
const evidencePath = args[0] ?? findLatestEvidence();

if (!evidencePath) {
  console.error("Usage: npm run report [path/to/evidence.json]");
  console.error("  or:  npm run report  (auto-detects latest run)");
  process.exit(1);
}

const evidence = JSON.parse(readFileSync(resolve(evidencePath), "utf8"));
const outDir = dirname(resolve(evidencePath));

const md = renderMarkdown(evidence);
const html = renderHtml(evidence);

writeFileSync(join(outDir, "report.md"), md);
writeFileSync(join(outDir, "report.html"), html);

console.log(`Reports written to ${outDir}/`);
console.log(`  report.md`);
console.log(`  report.html`);

/** Find the evidence.json in the most recent run directory. */
function findLatestEvidence() {
  const runsDir = process.env.NIGHTSHIFT_RUNS_DIR ?? "runs";
  if (!existsSync(runsDir)) return null;
  const dirs = readdirSync(runsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();
  for (const dir of dirs) {
    const p = join(runsDir, dir, "evidence.json");
    if (existsSync(p)) return p;
  }
  return null;
}
