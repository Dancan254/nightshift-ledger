import { existsSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";

export const SAFE_PROCESS_PATH = "/usr/local/bin:/usr/bin:/bin";

export function resolveExecutable(command) {
  if (isAbsolute(command)) return command;
  if (command.includes("/")) return resolve(command);
  for (const directory of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    const candidate = join(directory, command);
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    } catch {
      continue;
    }
  }
  throw new Error(`Executable not found on PATH: ${command}`);
}

export function childEnv(overrides = {}) {
  const env = { PATH: SAFE_PROCESS_PATH };
  for (const name of [
    "HOME", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "TMPDIR", "TEMP", "TMP",
    "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
  ]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return { ...env, ...overrides };
}
