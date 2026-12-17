/**
 * src/config.mjs — environment-based configuration loader.
 * Never logs token values; callers should treat returned config as opaque.
 *
 * Default model: claude-code:sonnet — uses the machine's signed-in `claude` CLI.
 * This model is for agent narration only (no tool calls).
 * Local alternative: ollama:gemma3:latest via Ollama (set OMEGA_LIVE_BASE_URL=http://localhost:11434/v1).
 * Override with NIGHTSHIFT_MODEL env var.
 */
export function loadConfig() {
  return {
    // Model: "claude-code:sonnet" uses the machine's signed-in `claude` CLI (narration only, no tools)
    // Override with NIGHTSHIFT_MODEL env var.
    // Local alternative: NIGHTSHIFT_MODEL=ollama:gemma3:latest with OMEGA_LIVE_BASE_URL=http://localhost:11434/v1
    model:          process.env.NIGHTSHIFT_MODEL         ?? "claude-code:sonnet",
    publish:        process.env.NIGHTSHIFT_PUBLISH       === "true",
    pollIntervalMs: Number(process.env.NIGHTSHIFT_POLL_INTERVAL ?? 300) * 1000,

    // SonarQube — token is never stored in checkpoints or logs
    // Token is optional for public SonarQube Cloud projects.
    sonarToken:      process.env.SONAR_TOKEN             ?? "",
    sonarProjectKey: process.env.SONAR_PROJECT_KEY       ?? "Dancan254_nightshift-ledger",
    sonarOrg:        process.env.SONAR_ORG               ?? "dancan254",
    sonarBaseUrl:    process.env.SONAR_BASE_URL          ?? "https://sonarcloud.io",
    sonarFixturePath:process.env.SONAR_FIXTURE_PATH      ?? "",

    // Omega local narration (Ollama via OpenAI-compatible endpoint)
    omegaLiveBaseUrl:process.env.OMEGA_LIVE_BASE_URL     ?? "http://localhost:11434/v1",

    // GitHub
    githubToken:     process.env.GITHUB_TOKEN            ?? "",

    // Worktrees base dir (relative to cwd)
    worktreesDir:    process.env.NIGHTSHIFT_WORKTREES    ?? "worktrees",

    // Runs output dir
    runsDir:         process.env.NIGHTSHIFT_RUNS_DIR     ?? "runs",
  };
}

/** Returns the Tirion CLI binary path: respects TIRION_BIN env override. */
export function tirionBin() {
  return process.env.TIRION_BIN ?? "tirion";
}
