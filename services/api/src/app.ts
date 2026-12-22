import { hash } from "@stellar/stellar-sdk";
import type { AppInfo } from "@emerald/sdk";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { type Db, openDb } from "./db.ts";
import { createEngine } from "./engine.ts";
import { loadSamples } from "./samples.ts";
import { createServer } from "./server.ts";
import { fixtureSource } from "./sources/fixture.ts";
import { rpcSource } from "./sources/rpc.ts";
import type { Source } from "./sources/types.ts";
import { createStore } from "./store.ts";
import { createWorker } from "./worker.ts";

const FIXTURE_PASSPHRASE = "Emerald Fixture Network ; December 2026";
const SWEEP_MS = 5 * 60_000;

async function deployed(fixturesDir: string): Promise<{ observerId?: string; registryId?: string }> {
  const text = await readFile(join(fixturesDir, "testnet.json"), "utf8").catch(() => "{}");
  return JSON.parse(text);
}

async function defaultObserver(fixturesDir: string): Promise<string> {
  const id = (await deployed(fixturesDir)).observerId;
  if (!id) throw new Error("Set OBSERVER_ID to a deployed observer contract");
  return id;
}

/** Wires everything together. Tests pass their own source or database. */
export async function createApp(config: Config, overrides: { source?: Source; db?: Db } = {}) {
  const log = (entry: Record<string, unknown>) => {
    if (config.log) console.log(JSON.stringify({ time: new Date().toISOString(), ...entry }));
  };
  const samples = await loadSamples(config.fixturesDir);
  const source =
    overrides.source ??
    (config.mode === "fixture"
      ? fixtureSource(samples.values(), FIXTURE_PASSPHRASE)
      : rpcSource({
          url: config.rpcUrl,
          passphrase: config.passphrase,
          observerId: config.observerId ?? (await defaultObserver(config.fixturesDir)),
        }));
  const networkId = Buffer.from(hash(Buffer.from(source.passphrase))).toString("hex");
  const db = overrides.db ?? (await openDb(config.databaseUrl));
  const store = createStore(db, config);
  const engine = createEngine(config.engineBin);

  const entries = await store.pinSamples(samples.values(), networkId);
  const info: AppInfo = {
    network: config.mode,
    passphrase: source.passphrase,
    contracts: entries,
    registryId: config.mode === "testnet" ? ((await deployed(config.fixturesDir)).registryId ?? null) : null,
  };
  const server = await createServer({ ...config, store, source, engine, samples, info, networkId, log });
  const worker = createWorker({ store, source, engine, networkId, maxPages: config.maxPages, log });

  const shutdown = new AbortController();
  const loops = Array.from({ length: config.workers }, () => worker.loop(shutdown.signal));
  const sweep = () => store.sweep().catch((error) => log({ event: "sweep_error", detail: String(error) }));
  await sweep();
  const sweeper = setInterval(sweep, SWEEP_MS);

  return {
    server,
    store,
    worker,
    db,
    async close() {
      clearInterval(sweeper);
      await server.close();
      shutdown.abort(new Error("shutdown"));
      await Promise.all(loops);
      await db.close();
    },
  };
}
