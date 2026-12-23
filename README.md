# 🌙 NightShift Ledger

[![Tests](https://github.com/Dancan254/nightshift-ledger/actions/workflows/test.yml/badge.svg)](https://github.com/Dancan254/nightshift-ledger/actions/workflows/test.yml)
[![SonarQube quality gate](https://sonarcloud.io/api/project_badges/measure?project=Dancan254_nightshift-ledger&metric=alert_status)](https://sonarcloud.io/project/overview?id=Dancan254_nightshift-ledger)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

Autonomous overnight maintenance agent for **Java codebases**.
Four Omega model-backed agents (Scout, Repair Lead, Verifier, Reporter) reason over
SonarQube findings, hand repair work to Tirion in isolated Git worktrees, verify
independently with real tests and quality gates, and generate a polished morning evidence
report. No auto-merge, ever.

**Repository:** https://github.com/Dancan254/nightshift-ledger  
**SonarCloud:** https://sonarcloud.io/project/overview?id=Dancan254_nightshift-ledger  
**Demo video:** https://youtu.be/mM0W5LLm1P8

[![NightShift Ledger morning report showing three verified repairs and a green SonarQube gate](assets/dashboard-preview.png)](dashboard.html)

## Verified evidence

- [Three real Java repairs](runs/ns-1797532718017-1/report.md): Tirion removed an unused local, simplified a useless assignment, and removed an unused import in `LedgerService.java`. Each bounded diff passed all 11 JUnit tests and the orchestrator suite. Publication was disabled.
- [Longest unattended shift](runs/shift-1797475062850.log): 57 cycles ran continuously for **5h17m41s** before SIGTERM. This is retained as honest evidence but does **not** satisfy the event's consecutive six-hour qualification requirement.
- [Real stop-and-resume run](runs/ns-1797475165853-1/checkpoints.jsonl): the process stopped after `verify`; the same run resumed at `verifier_agent` and completed without repeating finished phases.
- [Live SonarQube gate](https://sonarcloud.io/project/overview?id=Dancan254_nightshift-ledger): **OK** on the real project, with zero open issues.
- [CI history](https://github.com/Dancan254/nightshift-ledger/actions): unit, crash/recovery, and demo-target tests.

---

## Architecture

```
                    ┌──────────────────────────────────────────────────────┐
                    │                NightShift Ledger                     │
                    │                                                      │
  SonarCloud ──────►│  scout_step ──► Scout agent ──► repair_step         │
  (REST API)        │    ──► Repair Lead agent ──► verify_step             │
                    │    ──► Verifier agent ──► Reporter agent             │
                    │    ──► report_step ──► publish_step                  │
                    │                                                      │
                    │  AgentWorkflowRunner (Omega)                         │
                    │  4 agentSteps (narration) + 5 toolSteps (actions)    │
                    │  Checkpoint: atomic temp+rename after each superstep │
                    │  Journal: append-only JSONL for idempotency          │
                    └─────────────────┬────────────────────────────────────┘
                                      │ CommandSubagentRunner
                                      ▼
                    ┌────────────────────────────────┐
                    │  Tirion CLI (isolated worktree) │
                    │  tirion --prompt -              │
                    │  --format result-json           │
                    │  --cd <worktree>                │
                    │  --session-id <id>              │
                    │  --access workspace             │
                    │  --no-memory-auto-save          │
                    │  --resume-existing              │
                    └────────────────────────────────┘
```

### Workflow phases

| Phase | Kind | What it does |
|---|---|---|
| **scout_step** | tool | Fetches open issues from SonarQube, filters by allowlist (5 safe rule IDs) |
| **Scout agent** | agent | Narrates findings; note passed to Repair Lead as context |
| **repair_step** | tool | For each issue: creates isolated git worktree (branch includes runId), writes work order, runs `tirion` via `CommandSubagentRunner`, journals for idempotency |
| **Repair Lead agent** | agent | Narrates repair attempts; note passed to Verifier |
| **verify_step** | tool | Derives changed files from `git status --porcelain`, reads bounded diff, runs root tests and each changed file's nearest Maven or Gradle module, then polls SonarQube quality gate (OK only passes; ERROR/WARN/NONE all block). Rejects no-change repairs. |
| **Verifier agent** | agent | Assesses verification results; note passed to Reporter |
| **Reporter agent** | agent | Drafts morning handover message for day-shift team |
| **report_step** | tool | Generates HTML + Markdown morning report with all agent notes; writes to `runs/<runId>/` |
| **publish_step** | tool | (opt-in) pushes branch + opens PR via `gh pr create`; looks up existing PR first |

### Scout allowlist (safe rule IDs only)

```
java:S1481   # unused local variable
java:S1854   # useless assignment
java:S1128   # unused import
java:S1068   # unused private field
java:S1155   # use isEmpty() instead of size comparisons
```

Any other rule → `SKIPPED`. Never acted on.

### Java build verification

- **Maven:** uses the nearest `pom.xml`; prefers the module's `mvnw` wrapper and otherwise runs system Maven in batch mode.
- **Gradle:** supports `build.gradle` and `build.gradle.kts`; prefers `gradlew` and disables the daemon.
- Every repair runs the affected Java module's tests. In this repository, the Omega orchestrator's Node test suite runs as well.
- Standalone Java repositories run their own build directly. Missing builds, unavailable Java, or failing tests block publication.
- The bundled `demo-target/` is a Java 17 Maven service with **11 JUnit tests** and three intentional safe findings.

### Trust boundaries

- SonarQube token (`SONAR_TOKEN`) is never stored in checkpoints, logs, or reports.
- SONAR_TOKEN is **optional** for public SonarQube Cloud projects. Without it, requests are
  made without Authorization. Private projects still require a token.
- Changed files come from `git status --porcelain` after Tirion exits; Tirion's JSON is advisory.
- A repair that made no changes is rejected by the verifier (`no_changes_made`).
- Tirion sandbox: `LocalSandbox` rooted at the worktree; only explicit Tirion config vars pass through.
- Quality gate is enforced by deterministic tool code, not model output.
- PRs require `NIGHTSHIFT_PUBLISH=true` explicitly. No auto-merge.
- Failed or missing evidence cannot publish.

---

## Setup

### Prerequisites

- Node.js ≥ 22.18 for the Omega orchestrator
- Java ≥ 17 for target projects
- Maven ≥ 3.9 or a project `mvnw`; Gradle projects can use `gradlew`
- Tirion CLI on PATH (`tirion --version`)
- **Kimi Code CLI** signed in (run `kimi` once to authenticate) for the default provider
- Optional: Claude Code CLI ≥ 2.1.349 for `claude-code:sonnet`
- `gh` CLI authenticated (`gh auth status`)
- SonarCloud project `Dancan254_nightshift-ledger` (org `dancan254`)
- Ollama (optional, local model alternative): `ollama pull gemma3:latest`

### Install

```bash
git clone https://github.com/Dancan254/nightshift-ledger
cd nightshift-ledger
npm ci
cp .env.example .env
# edit .env — SONAR_TOKEN optional for this public project
```

### Model setup

Default model: `kimi-code:default` via the machine's signed-in `kimi` CLI.
Alternative: `claude-code:sonnet` via the signed-in `claude` CLI.
This model is for **no-tool agent narration only**. It does not make tool calls.

```bash
# Authenticate Kimi Code CLI once (saves credentials locally):
kimi
# Then run NightShift — no provider API key is passed by the project:
npm run shift
```

**Local alternative (Ollama):**
```bash
ollama pull gemma3:latest
```
Configure in `.env`:
```bash
NIGHTSHIFT_MODEL=ollama:gemma3:latest
OMEGA_LIVE_BASE_URL=http://localhost:11434/v1
```

> **Evidence quality note:** CLI narration providers run with no agent tools and a minimal environment.
> Each call receives only the evidence for that step. Agent notes in Section 8 of the report are
> labelled **model-generated** and are advisory; deterministic tables in Sections 1–7 are authoritative.

---

## Commands

| Command | What it does |
|---|---|
| `npm test` | All unit tests — scripted model, fixture SonarQube, no network |
| `npm run test:crash` | Crash/resume test — SIGKILL mid-flight, saved-input regression, no duplicates |
| `npm run test:target` | Java demo-target tests — Maven + JUnit |
| `npm run demo` | Java repair demo — fixture SonarQube, real Tirion worker, no publish |
| `npm run shift` | Single cycle, then exit |
| `npm run shift -- --duration 6h` | Run for 6 real wall-clock hours |
| `npm run shift -- --resume <runId>` | Resume a crashed/interrupted run |
| `npm run report` | Regenerate reports from latest run evidence |
| `npm run report runs/<id>/evidence.json` | Regenerate reports for a specific run |

---

## Running for 6 hours

```bash
# Start a 6-hour shift (real wall-clock time):
npm run shift -- --duration 6h

# Or run in background with log:
npm run shift -- --duration 6h 2>&1 | tee shift-$(date +%Y%m%d).log
```

NightShift emits honest heartbeats while idle between cycles. It will not claim 6 hours
have passed early. When the duration ends (or on `SIGTERM`), it completes the current
cycle and exits. At the end of a multi-cycle shift, an aggregate morning report is generated
under `runs/shift-<id>/`.

---

## Crash/resume

```bash
# Resume a crashed/interrupted run:
npm run shift -- --resume ns-1704067200000-1
```

On crash:
- Workflow state is checkpointed atomically after each superstep.
- Original run input is saved to `runs/<runId>/input.json` on first start.

On resume:
- Saved `input.json` is used (not a newly generated input) — deterministic replay.
- A `crash_resume` event is appended to `crashEvents`.
- Completed steps do not rerun (Omega checkpoint semantics + journal idempotency).
- Resume is rejected if: run directory missing, input.json missing, no checkpoint, or already completed.

```bash
npm run test:crash    # Exercises SIGKILL + resume; asserts no duplicate side effects
```

---

## Morning report

Reports are written to `runs/<runId>/` (one directory per cycle, never overwritten):

- `report.md` — Markdown morning report with agent notes and handover
- `report.html` — Self-contained HTML dashboard generated locally (not committed per run)
- `dashboard.html` — Canonical responsive HTML dashboard for the latest evidenced run (committed); open it directly in a browser to inspect repair records and test output
- `evidence.json` — Full run evidence (tokens/secrets redacted; issueKey preserved)
- `journal.jsonl` — Durable side-effect log with idempotency keys
- `checkpoint.json` — Latest workflow checkpoint (for crash resume)
- `checkpoints.jsonl` — Checkpoint history
- `events.jsonl` — Timestamped JSONL event log for every workflow step/checkpoint

Multi-cycle shifts also generate `runs/shift-<id>/` with an aggregate morning report.

---

## Limitations

- Real 6-hour runs require a live Tirion CLI and SonarQube project.
- SonarQube quality gate polling is real only when SONAR_TOKEN is set or the project is public;
  demo uses fixture.
- The crash/resume test uses a deterministic hanging double (never hangs real Tirion).
- Local model `ollama:gemma3:latest` is for narration only; code-editing quality depends on the model.
- **Vortex checks are NOT integrated**: the configured free SonarQube organization does not have
  the Vortex entitlement. Standard SonarQube Cloud issue/quality-gate APIs remain integrated.
  Do not rely on Vortex gate results from this project.

---

## Tools Used

- **Tirion** — primary implementation tool; planned and wrote the project and performed real supervised repairs
- **Kimi Code** — orchestrated prompts, runtime verification and targeted hardening; Kimi CLI provides narration
- **Omega SDK** (`@future-agi/omega-core` v1.4.2) — agent workflow runner, subagent supervision
- **SonarCloud** — code quality gate
- **GitHub Actions** — CI pipeline

---

## License

Apache-2.0. See [LICENSE](LICENSE).
