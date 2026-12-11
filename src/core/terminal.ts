/**
 * Terminal capability for Agent.
 * Provides bounded command execution with strict safety limits.
 * In production this is intended to be backed by a remote runner or sandboxed environment.
 * On Workers it returns a clear "not available in this runtime" until a runner is connected.
 */
import type { ToolDefinition } from "./tool-registry";

const MAX_OUTPUT = 8000;
const DEFAULT_TIMEOUT_MS = 15_000;

export interface TerminalRunner {
  exec(input: { command: string; cwd?: string; timeoutMs?: number }): Promise<{
    exitCode: number;
    stdout: string;
    stderr: string;
  }>;
}

export function createTerminalTools(runner: TerminalRunner | null): ToolDefinition[] {
  return [
    {
      name: "terminal_exec",
      risk: "write",
      description: "Run a shell command in a bounded environment. Use for listing files, checking versions, running tests, building, or inspecting local state. Never use for network attacks, credential dumping, or destructive system changes. Prefer research tools for public web information. Returns exit code, stdout and stderr.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          command: { type: "string", minLength: 1, maxLength: 1000 },
          cwd: { type: "string", maxLength: 500 },
          timeoutMs: { type: "integer", minimum: 1000, maximum: 60000 }
        },
        required: ["command"]
      },
      async execute(args) {
        const command = String(args.command ?? "").trim();
        if (!command) return { status: "error", error: "Empty command" };
        if (/\b(rm\s+-rf|mkfs|dd\s+if=|:\(\)\{\s*:\|:&\s*\};|sudo\s+|passwd|chmod\s+777|curl\s+.*\|\s*(ba)?sh|wget\s+.*\|\s*sh)\b/i.test(command)) {
          return { status: "blocked", error: "Command matches a blocked pattern. Ask the owner if this is intentional." };
        }
        if (!runner) {
          return {
            status: "unavailable",
            command,
            error: "Terminal runner is not connected in this environment. Research and browser tools remain available.",
            hint: "For public information use search_web + web_read. For interactive pages use browser tools."
          };
        }
        const timeoutMs = Math.min(60_000, Math.max(1000, Number(args.timeoutMs) || DEFAULT_TIMEOUT_MS));
        try {
          const result = await runner.exec({
            command,
            cwd: typeof args.cwd === "string" ? args.cwd : undefined,
            timeoutMs
          });
          return {
            status: result.exitCode === 0 ? "ok" : "failed",
            command,
            exitCode: result.exitCode,
            stdout: (result.stdout || "").slice(0, MAX_OUTPUT),
            stderr: (result.stderr || "").slice(0, MAX_OUTPUT),
            truncated: (result.stdout?.length || 0) + (result.stderr?.length || 0) > MAX_OUTPUT
          };
        } catch (err) {
          return { status: "error", command, error: String((err as Error).message).slice(0, 200) };
        }
      }
    }
  ];
}
