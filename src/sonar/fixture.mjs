/**
 * src/sonar/fixture.mjs — file-backed fixture SonarQube provider.
 * CLEARLY LABELLED FOR DEMOS AND TESTS ONLY. Never use in production.
 */
import { readFileSync } from "node:fs";

export class FixtureSonarProvider {
  #path;

  /** @param {string} fixturePath - path to sonar-issues.json */
  constructor(fixturePath) {
    this.#path = fixturePath;
  }

  /** Returns fixture issues (labelled as fixture data). */
  async fetchIssues(_config) {
    const raw = JSON.parse(readFileSync(this.#path, "utf8"));
    const issues = Array.isArray(raw) ? raw : (raw.issues ?? []);
    // Stamp each issue to make it traceable as fixture data
    return issues.map((issue) => ({ ...issue, _fixture: true, _fixturePath: this.#path }));
  }

  /**
   * Returns fixture quality gate result. Defaults to OK unless the fixture overrides it.
   * @param {object} _config
   * @returns {Promise<{status: string, conditions: object[], _fixture: true}>}
   */
  async fetchQualityGate(_config) {
    let gateStatus = "OK";
    try {
      const raw = JSON.parse(readFileSync(this.#path, "utf8"));
      if (raw.qualityGate) gateStatus = raw.qualityGate.status ?? "OK";
    } catch { /* use default */ }
    return { status: gateStatus, conditions: [], _fixture: true };
  }
}
