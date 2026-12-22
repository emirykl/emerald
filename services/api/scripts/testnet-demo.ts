/**
 * Publishes both demo tokens to Testnet, runs the scenario and records the
 * evidence under `fixtures/testnet-*`. Accounts are created for this run and
 * their keys are never written anywhere.
 *
 *   pnpm testnet:demo
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  Address,
  Contract,
  hash,
  Keypair,
  nativeToScVal,
  Networks,
  Operation,
  rpc,
  type Transaction,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import type { EvaluationInput, Observation, RawEvent, ScenarioAction, Status } from "@emerald/sdk";
import { loadConfig } from "../src/config.ts";
import { createEngine } from "../src/engine.ts";
import { rpcSource, sleep } from "../src/sources/rpc.ts";
import { sha256 } from "../src/store.ts";

const config = loadConfig();
const passphrase = Networks.TESTNET;
const server = new rpc.Server(config.rpcUrl);
const engine = createEngine(config.engineBin);
const context = { signal: AbortSignal.timeout(5 * 60_000), onRetry() {} };
const wasmDir = new URL("../../../contracts/wasm/", import.meta.url);
const i128 = (value: string) => nativeToScVal(BigInt(value), { type: "i128" });
const address = (value: string) => new Address(value).toScVal();

async function submit(signer: Keypair, operation: xdr.Operation) {
  const account = await server.getAccount(signer.publicKey());
  const draft = new TransactionBuilder(account, { fee: "1000000", networkPassphrase: passphrase })
    .addOperation(operation)
    .setTimeout(60)
    .build();
  const tx = (await server.prepareTransaction(draft)) as Transaction;
  tx.sign(signer);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING") throw new Error(`transaction refused: ${sent.status}`);
  const result = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${sent.hash}: ${result.status}`);
  return { hash: sent.hash, ledger: result.ledger, value: result.returnValue };
}

async function publish(signer: Keypair, file: string, constructorArgs: xdr.ScVal[]) {
  const wasm = await readFile(new URL(file, wasmDir));
  // Testnet rent can push an upload above the fee limit of a plain transaction.
  // Stellar CLI wraps such an upload in a fee bump, so the code is uploaded there.
  await server.getContractWasmByHash(hash(wasm)).catch(() => {
    throw new Error(
      `Upload the code first: stellar contract upload --wasm contracts/wasm/${file} --source-account <key> --network testnet`,
    );
  });
  const created = await submit(
    signer,
    Operation.createCustomContract({
      address: new Address(signer.publicKey()),
      wasmHash: hash(wasm),
      constructorArgs,
    }),
  );
  return { id: Address.fromScVal(created.value!).toString(), tx: created.hash };
}

async function runScenario(observerId: string, spec: { id: string; contract: string; label: string; expected: Status }) {
  const source = rpcSource({ url: config.rpcUrl, passphrase, observerId });
  const [admin, holder, peer] = [Keypair.random(), Keypair.random(), Keypair.random()];
  await Promise.all([admin, holder].map((key) => server.fundAddress(key.publicKey())));
  const token = await publish(admin, `fixture_${spec.contract}.wasm`, [
    address(admin.publicKey()),
    nativeToScVal(spec.label, { type: "string" }),
    nativeToScVal("EMLP", { type: "string" }),
  ]);
  const contract = new Contract(token.id);

  /** Waits until the source has closed the ledger of the last transaction. */
  async function observe(minimum: number): Promise<Observation> {
    for (;;) {
      const seen = await source.observe(token.id, holder.publicKey(), context);
      if (seen.ok && seen.observation.ledger >= minimum) return seen.observation;
      if (!seen.ok && seen.reason !== "LEDGER_UNALIGNED") throw new Error(seen.detail);
      await sleep(1_000, context.signal);
    }
  }

  const minted = await submit(admin, contract.call("mint", address(holder.publicKey()), i128("1000")));
  const baseline = await observe(minted.ledger);
  const transactions: Record<string, string> = { deploy: token.tx, mint: minted.hash };
  const actions: ScenarioAction[] = [];
  const checkpoints: Observation[] = [];
  for (const [action, amountRaw] of [["transfer_out", "200"], ["accrue", "150"], ["transfer_out", "100"]] as const) {
    const sent =
      action === "accrue"
        ? await submit(admin, contract.call("accrue", address(holder.publicKey()), i128(amountRaw)))
        : await submit(
            holder,
            contract.call("transfer", address(holder.publicKey()), address(peer.publicKey()), i128(amountRaw)),
          );
    transactions[`${action}_${amountRaw}`] = sent.hash;
    actions.push({ ledger: sent.ledger, action, amountRaw });
    checkpoints.push(await observe(sent.ledger));
  }
  const observation = checkpoints.pop()!;

  const events: RawEvent[] = [];
  const query = { tokenId: token.id, fromLedger: baseline.ledger, toLedger: observation.ledger };
  let page = await source.events({ ...query, cursor: null }, context);
  events.push(...page.events);
  while (page.coveredThrough < observation.ledger) {
    const next = await source.events({ ...query, cursor: page.cursor }, context);
    if (next.cursor === page.cursor) await sleep(1_000, context.signal);
    events.push(...next.events);
    page = next;
  }

  const input: EvaluationInput = {
    schemaVersion: "1.0",
    ruleVersion: "1.0",
    reportId: `sample-${spec.id}`,
    createdAt: new Date().toISOString(),
    network: { id: baseline.networkId, passphrase },
    tokenId: token.id,
    tokenLabel: spec.label,
    holder: holder.publicKey(),
    source: { kind: "rpc", id: source.id },
    baseline,
    checkpoints,
    observation,
    coverage: {
      fromLedger: baseline.ledger,
      toLedger: observation.ledger,
      sourceOldestLedger: page.oldestLedger,
      sourceLatestLedger: page.latestLedger,
      complete: true,
      gaps: [],
      readErrors: [],
    },
    events,
    scenario: {
      id: spec.id,
      contract: spec.contract,
      synthetic: false,
      // Same digest as the fixture harness: start balance plus ordered inputs.
      inputsDigest: sha256(JSON.stringify([baseline.balanceRaw, actions.map((a) => [a.action, a.amountRaw])])),
      expectedStatus: spec.expected,
      actions,
    },
  };
  const { report, files } = await engine.evaluate(input);
  if (report.status !== spec.expected) throw new Error(`${spec.id}: ${report.status}, expected ${spec.expected}`);
  const directory = join(config.fixturesDir, spec.id);
  await mkdir(directory, { recursive: true });
  await Promise.all(files.map((file) => writeFile(join(directory, file.name), file.content)));
  console.log(`${spec.id}: ${report.status} index=${report.indexedRaw} contract=${report.contractRaw} ${token.id}`);
  return [spec.id, { contractId: token.id, codeHash: observation.codeHash, transactions }] as const;
}

const recordFile = join(config.fixturesDir, "testnet.json");
const previous = JSON.parse(await readFile(recordFile, "utf8").catch(() => "{}")) as Record<string, unknown>;
let observerId = previous.observerId as string | undefined;
if (!observerId) {
  const publisher = Keypair.random();
  await server.fundAddress(publisher.publicKey());
  observerId = (await publish(publisher, "emerald_observer.wasm", [])).id;
}
const contracts = await Promise.all([
  runScenario(observerId, {
    id: "testnet-silent-accrual",
    contract: "silent_accrual",
    label: "Emerald LP",
    expected: "MISMATCH",
  }),
  runScenario(observerId, {
    id: "testnet-compliant-accrual",
    contract: "compliant_accrual",
    label: "Emerald LP v2",
    expected: "MATCH",
  }),
]);
const record = { ...previous, recordedAt: new Date().toISOString(), passphrase, observerId, contracts: Object.fromEntries(contracts) };
await writeFile(recordFile, `${JSON.stringify(record, null, 2)}\n`);
