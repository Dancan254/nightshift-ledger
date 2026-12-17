import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { childEnv, resolveExecutable } from "../process.mjs";
import { serializePrompt } from "./claude-code.mjs";

const execFileAsync = promisify(execFile);
const PREFIX = "kimi-code:";

export function parseKimiStream(stdout) {
  let content;
  for (const line of stdout.split("\n").filter((line) => line.trim())) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      throw new Error("KimiCodeProvider: invalid stream-json event");
    }
    if (event.type === "error" || event.role === "error") {
      throw new Error("KimiCodeProvider: the CLI reported an error");
    }
    if (event.role === "assistant" && typeof event.content === "string") {
      content = event.content;
    }
  }
  if (!content) throw new Error("KimiCodeProvider: no assistant response in stream-json output");
  return { content };
}

export function createKimiCodeProvider({ modelSpec, kimiBin = "kimi", timeoutMs = 120_000 } = {}) {
  if (!modelSpec?.startsWith(PREFIX)) {
    throw new Error(`createKimiCodeProvider: expected ${PREFIX}<model>, got ${modelSpec}`);
  }
  const model = modelSpec.slice(PREFIX.length).trim() || "default";
  return {
    id: modelSpec,
    supports: ["text"],
    billing: "paid",
    billingSource: "caller",
    requestModel: model,
    async generate(request) {
      const args = ["--prompt", serializePrompt(request), "--output-format", "stream-json"];
      if (model !== "default") args.push("--model", model);
      try {
        const result = await execFileAsync(resolveExecutable(kimiBin), args, {
          cwd: tmpdir(),
          env: childEnv(),
          timeout: timeoutMs,
          maxBuffer: 2 * 1024 * 1024,
          signal: request.signal,
          windowsHide: true,
        });
        return parseKimiStream(result.stdout);
      } catch (error) {
        if (error.message?.startsWith("KimiCodeProvider:")) throw error;
          const code = error.code ?? "UNKNOWN";
          throw new Error(`KimiCodeProvider: CLI call failed (${code}); ensure Kimi Code is signed in`);
      }
    },
  };
}
