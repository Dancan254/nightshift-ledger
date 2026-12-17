/**
 * src/sonar/http.mjs — real SonarQube Web API provider.
 * Token is read from env at call time, never stored in results.
 *
 * Token is OPTIONAL for public SonarQube Cloud projects.
 * When SONAR_TOKEN is set, Bearer authorization is sent (required for private projects).
 * When SONAR_TOKEN is absent, requests are made without authorization (public project support).
 *
 * Note: Vortex checks are NOT integrated — the configured SonarQube organization does not have
 * the Vortex entitlement on the free tier. Standard SonarQube Cloud issue/quality-gate APIs
 * are used instead.
 */

/** Build fetch headers, optionally including Bearer auth. */
function buildHeaders(token) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export class HttpSonarProvider {
  /**
   * Fetch open issues for the project.
   * @param {object} config - from loadConfig()
   * @returns {Promise<object[]>} raw SonarQube issue objects
   */
  async fetchIssues(config) {
    const { sonarBaseUrl, sonarProjectKey, sonarOrg, sonarToken } = config;

    const params = new URLSearchParams({
      componentKeys: sonarProjectKey,
      organization: sonarOrg,
      statuses: "OPEN",
      resolved: "false",
      ps: "100",
    });
    const url = `${sonarBaseUrl}/api/issues/search?${params}`;
    const res = await fetch(url, { headers: buildHeaders(sonarToken) });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`SonarQube issues fetch failed: ${res.status} ${body.slice(0, 200)}`);
    }
    const data = await res.json();
    return data.issues ?? [];
  }

  /**
   * Fetch the quality gate status for the project.
   * @param {object} config
   * @returns {Promise<{status: "OK"|"ERROR"|"WARN"|"NONE", conditions?: object[]}>}
   */
  async fetchQualityGate(config) {
    const { sonarBaseUrl, sonarProjectKey, sonarToken } = config;

    const params = new URLSearchParams({ projectKey: sonarProjectKey });
    const url = `${sonarBaseUrl}/api/qualitygates/project_status?${params}`;
    const res = await fetch(url, { headers: buildHeaders(sonarToken) });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`SonarQube quality gate fetch failed: ${res.status} ${body.slice(0, 200)}`);
    }
    const data = await res.json();
    return {
      status: data.projectStatus?.status ?? "NONE",
      conditions: data.projectStatus?.conditions ?? [],
    };
  }
}
