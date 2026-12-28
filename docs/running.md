[← Back to the README](../README.md)

# Running NightShift

## Prerequisites

- Node.js ≥ 22.18 for the Omega orchestrator
- Java ≥ 17 for target projects
- Maven ≥ 3.9 or a project `mvnw`; Gradle projects can use `gradlew`
- Tirion CLI on PATH (`tirion --version`)
- **Kimi Code CLI** signed in (run `kimi` once to authenticate) for the default provider
- Optional: Claude Code CLI ≥ 2.1.349 for `claude-code:sonnet`
- `gh` CLI authenticated (`gh auth status`)
- SonarCloud project `Dancan254_nightshift-ledger` (org `dancan254`)
- Ollama (optional, local model alternative): `ollama pull gemma3:latest`

## Install

```bash
git clone https://github.com/Dancan254/nightshift-ledger
cd nightshift-ledger
npm ci
cp .env.example .env
# edit .env — SONAR_TOKEN optional for this public project
```

## Model setup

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
