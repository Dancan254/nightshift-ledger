/**
 * src/models/claude-code.mjs — Omega ModelProvider adapter for the `claude` CLI.
 *
 * Handles model specs of the form `claude-code:<model>` (e.g. `claude-code:sonnet`).
 * Default model part: `sonnet`.
 *
 * These four agents are no-tool narration only.
 * - Tools are REJECTED with a clear error.
 * - Non-text content parts are REJECTED with a clear error.
 * - The system prompt (agent instructions) is prepended to the user message.
 *
 * The CLI is invoked with a minimal environment (PATH, HOME, locale only).
 * No API keys or tokens are copied from the parent process.
 * The CLI reads its own saved login credentials.
 *
 * CLI flags used:
 *   --print  --model <model>  --output-format json
 *   --tools ''               (empty tools — no tool use)
 *   --permission-mode plan   (no filesystem/network mutations from CLI)
 *   --no-session-persistence (stateless; each call is independent)
 *   --prompt-suggestions false
 *   --restricted             (restricts CLI capabilities)
 *   --strict-mcp-config      (no MCP server injection)
 *
 * Output: `{ content: string, usage?: { inputTokens, outputTokens } }`
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Default timeout for a single CLI call (90 seconds). */
const DEFAULT_TIMEOUT_MS = 90_000;

/** Maximum stdout buffer (8 MB). */
const MAX_STDOUT_BYTES = 8 * 1024 * 1024;

/** Model part prefix to strip when passing to CLI. */
const VENDOR_PREFIX = "claude-code:";

/** Minimal safe environment for the Claude CLI subprocess. */
function minimalEnv() {
  const env = {};
  // PATH and HOME are required for the CLI to find itself and its config.
  if (process.env.PATH)  env.PATH  = process.env.PATH;
  if (process.env.HOME)  env.HOME  = process.env.HOME;
  // Locale variables (safe, non-secret).
  for (const k of ["LANG", "LC_ALL", "LC_CTYPE", "TERM"]) {
    if (process.env[k]) env[k] = process.env[k];
  }
  // XDG dirs so the CLI can find its config.
  if (process.env.XDG_CONFIG_HOME) env.XDG_CONFIG_HOME = process.env.XDG_CONFIG_HOME;
  if (process.env.XDG_DATA_HOME)   env.XDG_DATA_HOME   = process.env.XDG_DATA_HOME;
  return env;
}

/**
 * Serialize an Omega model request into a single bounded text prompt.
 *
 * The agent's system instructions (from request.agent.instructions) are
 * prepended as a clearly delimited block so the CLI treats them as context.
 *
 * @param {object} request - Omega ModelRequest
 * @returns {string} prompt text
 * @throws {Error} if any non-text content parts or offered tools are present
 */
export function serializePrompt(request) {
  // Reject tool use — these agents must be narration-only.
  if (Array.isArray(request.tools) && request.tools.length > 0) {
    throw new Error(
      `ClaudeCodeProvider: tool calls are not supported — these agents are narration-only. ` +
      `Offered tools: ${request.tools.map((t) => t.name ?? t.id ?? "(unnamed)").join(", ")}`
    );
  }

  const parts = [];

  // Prepend agent system instructions if present.
  const instructions = request.agent?.instructions;
  if (instructions && typeof instructions === "string" && instructions.trim()) {
    parts.push(`=== SYSTEM INSTRUCTIONS ===\n${instructions.trim()}\n=== END SYSTEM INSTRUCTIONS ===\n`);
  }

  // Serialize messages.
  for (const msg of request.messages ?? []) {
    const role = msg.role ?? "user";
    let text;

    if (typeof msg.content === "string") {
      text = msg.content;
    } else if (Array.isArray(msg.content)) {
      // Extract text parts; reject non-text.
      const textParts = [];
      for (const part of msg.content) {
        if (part.type === "text" && typeof part.text === "string") {
          textParts.push(part.text);
        } else {
          throw new Error(
            `ClaudeCodeProvider: non-text content part "${part.type}" in message role="${role}" is not supported. ` +
            `Only text messages are accepted.`
          );
        }
      }
      text = textParts.join("\n");
    } else {
      text = "";
    }

    if (text.trim()) {
      parts.push(`[${role.toUpperCase()}]\n${text.trim()}`);
    }
  }

  return parts.join("\n\n");
}

/**
 * Parse the JSON stdout from `claude --output-format json`.
 * Expected shape: `{ result: string, is_error: boolean, usage?: {...} }`
 *
 * @param {string} stdout - raw stdout from CLI
 * @returns {{ content: string, usage?: object }}
 * @throws {Error} on parse failure, is_error=true, or missing result
 */
export function parseCLIOutput(stdout) {
  let parsed;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch (err) {
    throw new Error(`ClaudeCodeProvider: failed to parse CLI JSON output: ${err.message}`);
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error(`ClaudeCodeProvider: CLI output is not a JSON object`);
  }

  if (parsed.is_error === true) {
    // Provide a useful error without exposing raw output.
    const hint = typeof parsed.result === "string" ? parsed.result.slice(0, 200) : "(no detail)";
    throw new Error(`ClaudeCodeProvider: CLI reported is_error=true. Detail: ${hint}`);
  }

  if (typeof parsed.result !== "string") {
    throw new Error(
      `ClaudeCodeProvider: CLI response missing or non-string "result" field. ` +
      `Got: ${JSON.stringify(Object.keys(parsed ?? {}))}`
    );
  }

  const response = { content: parsed.result };

  // Map usage if available.
  if (parsed.usage && typeof parsed.usage === "object") {
    const u = parsed.usage;
    response.usage = {
      ...(typeof u.input_tokens  === "number" ? { inputTokens:  u.input_tokens  } : {}),
      ...(typeof u.output_tokens === "number" ? { outputTokens: u.output_tokens } : {}),
      ...(typeof u.cache_read_input_tokens    === "number" ? { cacheReadTokens:    u.cache_read_input_tokens    } : {}),
      ...(typeof u.cache_creation_input_tokens=== "number" ? { cacheCreationTokens:u.cache_creation_input_tokens} : {}),
    };
  }

  return response;
}

/**
 * Create a Claude Code CLI model provider.
 *
 * @param {object} opts
 * @param {string} opts.modelSpec - full spec e.g. "claude-code:sonnet"
 * @param {string} [opts.claudeBin="claude"] - path to the claude CLI binary
 * @param {number} [opts.timeoutMs] - per-call timeout in ms
 * @returns {object} Omega ModelProvider
 */
export function createClaudeCodeProvider({ modelSpec, claudeBin = "claude", timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (!modelSpec || !modelSpec.startsWith(VENDOR_PREFIX)) {
    throw new Error(`createClaudeCodeProvider: modelSpec must start with "${VENDOR_PREFIX}", got: ${modelSpec}`);
  }

  const modelPart = modelSpec.slice(VENDOR_PREFIX.length).trim() || "sonnet";

  const provider = {
    id: modelSpec,
    supports: ["text"],
    billing: "paid",
    billingSource: "caller",
    requestModel: modelPart,

    /**
     * Generate a narration response via the Claude CLI.
     * @param {object} request - Omega ModelRequest
     * @returns {Promise<{content: string, usage?: object}>}
     */
    async generate(request) {
      const prompt = serializePrompt(request);

      const args = [
        "--print",
        "--model", modelPart,
        "--output-format", "json",
        "--tools", "",
        "--permission-mode", "plan",
        "--no-session-persistence",
        "--prompt-suggestions", "false",
        "--restricted",
        "--strict-mcp-config",
        prompt,
      ];

      const env = minimalEnv();

      let stdout;
      try {
        const result = await execFileAsync(claudeBin, args, {
          env,
          maxBuffer: MAX_STDOUT_BYTES,
          timeout: timeoutMs,
          signal: request.signal ?? undefined,
          windowsHide: true,
        });
        stdout = result.stdout;
      } catch (err) {
        // Provide actionable error without leaking prompt content.
        const code = err.code ?? "UNKNOWN";
        if (err.killed || code === "ETIMEDOUT") {
          throw new Error(
            `ClaudeCodeProvider: claude CLI timed out after ${timeoutMs}ms (model: ${modelPart})`
          );
        }
        if (code === "ENOENT") {
          throw new Error(
            `ClaudeCodeProvider: claude CLI not found at "${claudeBin}". ` +
            `Install Claude Code CLI or set CLAUDE_BIN env var.`
          );
        }
        // stderr may contain useful hints (not the prompt).
        const stderr = typeof err.stderr === "string" ? err.stderr.slice(0, 300) : "";
        throw new Error(
          `ClaudeCodeProvider: claude CLI exited with error (code=${code}). ` +
          `${stderr ? `Stderr: ${stderr}` : "(no stderr)"}`
        );
      }

      return parseCLIOutput(stdout);
    },
  };

  return provider;
}

/**
 * Factory: choose the right narration model provider based on config.
 *
 * - `claude-code:<model>` → ClaudeCodeProvider (this adapter)
 * - anything else → createProviderFromModel with omegaLiveBaseUrl from config
 *
 * @param {object} config - loaded NightShift config
 * @returns {object} Omega ModelProvider
 */
export async function createNarrationModel(config) {
  const spec = config.model ?? "claude-code:sonnet";

  if (spec.startsWith("claude-code:")) {
    const claudeBin = process.env.CLAUDE_BIN ?? "claude";
    return createClaudeCodeProvider({ modelSpec: spec, claudeBin });
  }

  // Fall back to Omega's built-in provider factory (Ollama, OpenAI, etc.).
  const { createProviderFromModel } = await import("@future-agi/omega-core");
  return createProviderFromModel(spec, { baseUrl: config.omegaLiveBaseUrl });
}
