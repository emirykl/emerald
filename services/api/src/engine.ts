import { spawn } from "node:child_process";
import type { EvaluationInput, RawEvent, Report } from "@emerald/sdk";

export type BundleFile = { name: string; content: string };
export type NormalizedRecord = {
  eventId: string;
  kind: string;
  from: string | null;
  to: string | null;
  amountRaw: string | null;
  muxedId: string | null;
};

export class EngineFailure extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "EngineFailure";
    this.code = code;
  }
}

/** The only place that runs the Rust binary. Data goes over stdin, never argv. */
export function createEngine(binary: string) {
  function run(args: string[], input?: unknown, signal?: AbortSignal) {
    return new Promise<{ code: number; stdout: string }>((resolve, reject) => {
      const child = spawn(binary, args, {
        shell: false,
        env: {},
        stdio: ["pipe", "pipe", "pipe"],
        timeout: 30_000,
        signal,
      });
      const out: Buffer[] = [];
      let err = "";
      child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
      child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString().slice(0, 2_000)));
      child.on("error", reject);
      child.on("close", (code) => {
        if (code === null || code === 3) {
          const named = /^error ([A-Z_]+): (.*)/.exec(err);
          reject(new EngineFailure(named?.[1] ?? "ENGINE_FAILED", named?.[2] ?? "engine stopped"));
        } else {
          resolve({ code, stdout: Buffer.concat(out).toString("utf8") });
        }
      });
      child.stdin.on("error", () => {}); // reported through "close"
      child.stdin.end(input === undefined ? "" : JSON.stringify(input));
    });
  }

  return {
    async evaluate(input: EvaluationInput, signal?: AbortSignal) {
      const { stdout } = await run(["evaluate"], input, signal);
      return JSON.parse(stdout) as { report: Report; files: BundleFile[] };
    },
    async normalize(events: RawEvent[], signal?: AbortSignal) {
      if (events.length === 0) return [];
      return JSON.parse((await run(["normalize"], events, signal)).stdout) as NormalizedRecord[];
    },
    async replay(directory: string, signal?: AbortSignal) {
      const { code, stdout } = await run(["replay", "--json", directory], undefined, signal);
      return { exitCode: code, report: JSON.parse(stdout) as Report };
    },
    async template(directory: string) {
      return (await run(["template", directory])).stdout;
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;
