import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../../", import.meta.url));

function integer(name: string, fallback: number): number {
  const text = process.env[name];
  if (!text) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a whole number`);
  return value;
}

function engineBinary(): string {
  const candidates = [process.env.ENGINE_BIN, `${repo}target/cli/emerald`];
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) throw new Error("Engine binary not found. Run `pnpm engine` or set ENGINE_BIN.");
  return found;
}

export function loadConfig() {
  const mode = process.env.APP_MODE ?? "fixture";
  if (mode !== "fixture" && mode !== "testnet") throw new Error("APP_MODE must be fixture or testnet");
  return {
    mode: mode as "fixture" | "testnet",
    port: integer("PORT", 4000),
    host: process.env.HOST ?? "127.0.0.1",
    databaseUrl: process.env.DATABASE_URL || null,
    rpcUrl: process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org",
    passphrase: process.env.NETWORK_PASSPHRASE || "Test SDF Network ; September 2015",
    observerId: process.env.OBSERVER_ID || null,
    engineBin: engineBinary(),
    fixturesDir: process.env.FIXTURES_DIR ?? `${repo}fixtures`,
    retentionHours: integer("RETENTION_HOURS", 24),
    maxOpenRuns: integer("MAX_OPEN_RUNS", 100),
    workers: integer("WORKERS", 2),
    scansPerMinute: integer("SCANS_PER_MINUTE", 10),
    /** Upper bound on event pages per scan. Reaching it is a history gap. */
    maxPages: integer("MAX_PAGES", 200),
    /** Reverse proxies in front of the API whose X-Forwarded-For is trusted. */
    trustProxy: integer("TRUST_PROXY", 0),
    /** Header in which the web app names its visitor. Only for an API that nobody else can reach. */
    clientHeader: process.env.CLIENT_IP_HEADER?.toLowerCase() || null,
    secureCookie: process.env.COOKIE_SECURE === "true",
    log: process.env.LOG !== "off",
  };
}

export type Config = ReturnType<typeof loadConfig>;
