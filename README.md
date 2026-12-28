[![NightShift Ledger. Small Java fixes while you sleep, with proof in the morning.](docs/images/banner.png)](#try-it)

<div align="center">

**Agents that fix small Java issues overnight and show you the proof.**<br>
They find safe problems in SonarQube, repair each one in its own copy, and test it. Nothing is ever merged for you.

### [Watch the demo →](https://youtu.be/mM0W5LLm1P8)

[How it works](#how-it-works) · [Evidence](#the-evidence) · [Try it](#try-it) · [Limits](#limits)

</div>

[![Test status](https://github.com/Dancan254/nightshift-ledger/actions/workflows/test.yml/badge.svg)](https://github.com/Dancan254/nightshift-ledger/actions/workflows/test.yml) [![SonarQube quality gate](https://sonarcloud.io/api/project_badges/measure?project=Dancan254_nightshift-ledger&metric=alert_status)](https://sonarcloud.io/project/overview?id=Dancan254_nightshift-ledger)

## How it works

![Four steps: find safe issues in SonarQube, repair each one in its own copy, verify with real tests and the quality gate, and report the evidence by morning.](docs/images/how-it-works.png)

**The AI doesn't get to decide what passed.** Four agents explain the work, but ordinary code runs the tests, reads the diff and checks the quality gate. A repair that changes nothing is rejected.

It only touches five low-risk problems: unused variables, assignments, imports and private fields, and `size()` checks that should be `isEmpty()`. Everything else is skipped.

Opening pull requests is off until you turn it on. [Workflow, rules and trust boundaries](docs/architecture.md)

## What you wake up to

[![NightShift Ledger morning report showing three verified repairs and a green SonarQube gate](assets/dashboard-preview.png)](dashboard.html)

## The evidence

- [Three real Java repairs](runs/ns-1797532718017-1/report.md): Tirion removed an unused local, simplified a useless assignment, and removed an unused import in `LedgerService.java`. Each bounded diff passed all 11 JUnit tests and the orchestrator suite. Publication was disabled.
- [Longest unattended shift](runs/shift-1797475062850.log): 57 cycles ran continuously for **5h17m41s** before SIGTERM. This is retained as honest evidence but does **not** satisfy the event's consecutive six-hour qualification requirement.
- [Real stop-and-resume run](runs/ns-1797475165853-1/checkpoints.jsonl): the process stopped after `verify`; the same run resumed at `verifier_agent` and completed without repeating finished phases.
- [Live SonarQube gate](https://sonarcloud.io/project/overview?id=Dancan254_nightshift-ledger): **OK** on the real project, with zero open issues.
- [CI history](https://github.com/Dancan254/nightshift-ledger/actions): unit, crash/recovery, and demo-target tests.

## Try it

You need Node.js 22.18+, Java 17+, Maven, the [Kimi Code CLI](docs/running.md#prerequisites) signed in, and the Tirion CLI.

```bash
git clone https://github.com/Dancan254/nightshift-ledger
cd nightshift-ledger
npm ci
cp .env.example .env
npm test        # no network needed
npm run demo    # repairs the sample Java project, publishes nothing
```

For a real shift on your own project, run `npm run shift`. [Setup, all commands, six-hour runs and crash recovery](docs/running.md)

## Limits

- Real 6-hour runs require a live Tirion CLI and SonarQube project.
- SonarQube quality gate polling is real only when SONAR_TOKEN is set or the project is public;
  demo uses fixture.
- The crash/resume test uses a deterministic hanging double (never hangs real Tirion).
- Local model `ollama:gemma3:latest` is for narration only; code-editing quality depends on the model.
- **Vortex checks are NOT integrated**: the configured free SonarQube organization does not have
  the Vortex entitlement. Standard SonarQube Cloud issue/quality-gate APIs remain integrated.
  Do not rely on Vortex gate results from this project.

## Built with

- **Tirion** — primary implementation tool; planned and wrote the project and performed real supervised repairs
- **Kimi Code** — orchestrated prompts, runtime verification and targeted hardening; Kimi CLI provides narration
- **Omega SDK** (`@future-agi/omega-core` v1.4.2) — agent workflow runner, subagent supervision
- **SonarCloud** — code quality gate
- **GitHub Actions** — CI pipeline

## License

[Apache 2.0](LICENSE)
