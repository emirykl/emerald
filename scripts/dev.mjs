// Runs the API and the web app together. Without Docker or PostgreSQL the API
// uses an in-process database that is empty on every start.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
if (!process.env.ENGINE_BIN && !existsSync("target/cli/emerald")) {
  console.error("Build the engine first: pnpm engine");
  process.exit(1);
}
const children = ["@emerald/api", "@emerald/web"].map((name) =>
  spawn("pnpm", ["--filter", name, "dev"], { stdio: "inherit", env: process.env }),
);
const stop = () => children.forEach((child) => child.kill("SIGTERM"));
for (const child of children) child.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
