# NightShift Ledger — AGENTS.md

## Repository Purpose
Autonomous overnight maintenance agent. Four Omega model-backed agents (Scout, Repair Lead,
Verifier, Reporter) reason over tool evidence and produce narration notes that appear in the
morning report. Deterministic tool steps handle real fetching, repairs, tests, gates, file
output and publication. No auto-merge.

## Agent Graph

```
input
  → scout_step (tool: fetch+filter SonarQube)
  → scout_agent (agent: narrate findings, produce scoutNote)
  → repair_step (tool: run Tirion per issue, using scoutNote as context)
  → repair_agent (agent: narrate repairs, produce repairNote)
  → verify_step (tool: diff + tests + SQ gate)
  → verifier_agent (agent: assess verification, produce verifierNote)
  → reporter_agent (agent: draft morning handover message)
  → report_step (tool: write HTML+MD reports with agent notes)
  → publish_step (tool: open PRs, opt-in)
  → output
```

Each agent step makes exactly one model call per workflow run. Tool output is authoritative.
Agent notes are advisory and appear in Section 8 (Agent Notes) and Section 9 (Handover)
of the morning report.

## Changed-File Derivation

`getChangedFilesFromWorktree` uses `trimEnd()` (not `trim()`) before splitting on newlines so that
paths on the first line of `git status --porcelain` output are never truncated by stripping the
leading status space (e.g. ` M demo-target/src/app.mjs` → `demo-target/src/app.mjs`).

## Work-Order Conventions for Tirion

When NightShift dispatches a repair work order to Tirion (`tirion --prompt - --format result-json --cd <worktree>`):

1. **Minimal change**: fix only the specific SonarQube finding described. Do not change unrelated code.
2. **Safety first**: if a fix requires structural change or business logic understanding, reply `{"status":"skipped","reason":"..."}`.
3. **Test after fix**: always run `node --test` or the project's test script after making changes.
4. **Evidence**: always report changed files in the result JSON.
5. **No secrets**: never log tokens, passwords, or credentials. Never commit `.env`.
6. **Result format**: output must be valid JSON on stdout: `{"outcome":{"status":"completed",...},"changed_files":[...]}`.

## Test-Artifact Isolation

Before running tests in a worktree (verify step) or spawning Tirion (repair step), dedicated temp
directories are created and forwarded as `NIGHTSHIFT_RUNS_DIR` / `NIGHTSHIFT_WORKTREES`.
This ensures that test-generated run artifacts never appear in `git status --porcelain` and
do not pollute the verifier's diff check.

## Verifier Path Guard

After the `no_changes_made` check the Verifier rejects any changed file that:
- starts with `runs/`, `worktrees/`, `node_modules/`, `.env`, or `.git/`
- lies outside the first path component of `receipt.targetPath` (e.g. must be under `demo-target/`)

The `targetPath` is derived from `issue.component` with the Sonar project prefix removed and stored
in every repair receipt.

## Publication Flow

Before pushing, the publish step:
1. Runs `git add -- <changedFiles>` with an argument array (never shell string interpolation).
2. Checks for a staged diff; refuses (`pr_no_staged_diff`) if the index is empty.
3. Creates a bounded conventional commit (`fix(nightshift): <rule>`, max 72 chars).
4. Then pushes and performs the existing idempotent PR lookup/create.

## Allowlist (Safe Rule IDs)

Only these SonarQube rules are acted on:
- `javascript:S1481` — Remove unused local variable
- `javascript:S1854` — Remove useless assignment
- `javascript:S3504` — Replace `var` with `let` or `const`
- `javascript:S1128` — Remove unused import
- `javascript:S6582` — Prefer optional chaining

Any other rule → Tirion should refuse and return `{"status":"skipped","reason":"rule not in allowlist"}`.

## Repository Layout

```
src/            Main agent code (Scout, Repair, Verifier, Reporter)
demo-target/    Small sample app with intentional safe maintenance findings
test/           Unit and crash/resume tests (node:test, no external frameworks)
runs/           Evidence, Markdown reports, journals (retained — do not delete; per-run HTML is untracked)
dashboard.html  Canonical committed dashboard for the latest evidenced run
worktrees/      Isolated git worktrees (created at runtime — do not commit)
```

## Key Commands

```bash
npm test              # All unit tests (scripted model, no live network)
npm run test:crash    # Crash/resume test (SIGKILL + resume, saved-input regression)
npm run demo          # Demo run (fixture SonarQube, no publish)
npm run shift         # Production: one maintenance cycle
npm run shift -- --duration 6h  # Run for 6 real hours
npm run shift -- --resume <runId>  # Resume a crashed/interrupted run
npm run report        # Regenerate reports from latest run evidence
```

## --resume Workflow

```bash
node src/index.mjs --resume <runId>
# or:
npm run shift -- --resume <runId>
```

- Reopens `runs/<runId>/checkpoint.json` for the workflow state.
- Restores the original input from `runs/<runId>/input.json` (saved on first run start).
- Appends a truthful `crash_resume` event to `crashEvents`.
- Continues the unfinished workflow. Completed steps do not rerun.
- Rejects: missing run directory, missing input.json, no checkpoint, already-completed run.

## Trust Boundaries

- NightShift never reads or transmits SONAR_TOKEN except to SonarQube API calls.
- SONAR_TOKEN is optional for public SonarQube Cloud projects. When absent, requests are made
  without Authorization (public project support).
- Tirion uses its own saved credentials — NightShift passes only named non-secret config vars:
  TIRION_SETTINGS_PATH, TIRION_BUILD_PROVIDER_PROFILE, TIRION_BUILD_BASE_MODEL.
- Quality gates are enforced by tools (deterministic), not by model output.
- PRs are only opened when `NIGHTSHIFT_PUBLISH=true` and verifier passes.
- No auto-merge is ever performed.
- Changed files are derived from `git status --porcelain` after Tirion exits; Tirion's JSON is
  treated as advisory evidence only.
- A repair that made no changes is rejected by the verifier (no_changes_made).

## Model Configuration

Default model: `kimi-code:default` via the machine's signed-in `kimi` CLI.

**Requirement:** Kimi Code CLI must be installed and signed in. The CLI reads its own saved credentials.
Alternative: `claude-code:sonnet` via a signed-in `claude` CLI. No provider API key is passed by NightShift.

This model is for no-tool agent narration only. It does NOT make tool calls.
Tool calls or non-text content in agent requests are rejected with a clear error.

Local alternative: `NIGHTSHIFT_MODEL=ollama:gemma3:latest` with `OMEGA_LIVE_BASE_URL=http://localhost:11434/v1`.
Override CLI binary paths: `KIMI_BIN=<path>` or `CLAUDE_BIN=<path>` (defaults on PATH).
Override model: `NIGHTSHIFT_MODEL=<model-id>` (see `.env.example`).

## SonarQube / Vortex Note

Standard SonarQube Cloud issue/quality-gate APIs are integrated and working.
Vortex checks were attempted but are NOT integrated: the configured free SonarQube organization
does not have the Vortex entitlement. This is a known limitation. See README for details.
