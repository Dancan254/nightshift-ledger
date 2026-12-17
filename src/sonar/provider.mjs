/**
 * src/sonar/provider.mjs — SonarQube provider interface.
 * Returns the right provider based on SONAR_FIXTURE_PATH config.
 */
import { loadConfig } from "../config.mjs";

/**
 * Get the SonarQube provider for the current config.
 * Returns an object with `fetchIssues(config)` and `fetchQualityGate(config)`.
 */
export async function getSonarProvider(config) {
  const cfg = config ?? loadConfig();
  if (cfg.sonarFixturePath) {
    const { FixtureSonarProvider } = await import("./fixture.mjs");
    return new FixtureSonarProvider(cfg.sonarFixturePath);
  }
  const { HttpSonarProvider } = await import("./http.mjs");
  return new HttpSonarProvider();
}
