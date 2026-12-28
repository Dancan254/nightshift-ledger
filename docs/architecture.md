[← Back to the README](../README.md)

# Architecture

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

## Workflow phases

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

## Scout allowlist (safe rule IDs only)

```
java:S1481   # unused local variable
java:S1854   # useless assignment
java:S1128   # unused import
java:S1068   # unused private field
java:S1155   # use isEmpty() instead of size comparisons
```

Any other rule → `SKIPPED`. Never acted on.

## Java build verification

- **Maven:** uses the nearest `pom.xml`; prefers the module's `mvnw` wrapper and otherwise runs system Maven in batch mode.
- **Gradle:** supports `build.gradle` and `build.gradle.kts`; prefers `gradlew` and disables the daemon.
- Every repair runs the affected Java module's tests. In this repository, the Omega orchestrator's Node test suite runs as well.
- Standalone Java repositories run their own build directly. Missing builds, unavailable Java, or failing tests block publication.
- The bundled `demo-target/` is a Java 17 Maven service with **11 JUnit tests** and three intentional safe findings.

## Trust boundaries

- SonarQube token (`SONAR_TOKEN`) is never stored in checkpoints, logs, or reports.
- SONAR_TOKEN is **optional** for public SonarQube Cloud projects. Without it, requests are
  made without Authorization. Private projects still require a token.
- Changed files come from `git status --porcelain` after Tirion exits; Tirion's JSON is advisory.
- A repair that made no changes is rejected by the verifier (`no_changes_made`).
- Tirion sandbox: `LocalSandbox` rooted at the worktree; only explicit Tirion config vars pass through.
- Quality gate is enforced by deterministic tool code, not model output.
- PRs require `NIGHTSHIFT_PUBLISH=true` explicitly. No auto-merge.
- Failed or missing evidence cannot publish.
