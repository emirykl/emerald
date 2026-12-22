/**
 * Optional public record of a report digest.
 *
 *   pnpm report:onchain prepare <bundle>              shows what would be public
 *   pnpm report:onchain verify <bundle> <publisher>   compares with the chain
 *
 * `prepare` sends nothing. The publisher runs the printed command themselves.
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Account, Address, Contract, nativeToScVal, rpc, scValToNative, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { recordCommand, recordEntry } from "@emerald/sdk";
import { loadConfig } from "../src/config.ts";
import { createEngine } from "../src/engine.ts";

const [action, path, publisher] = process.argv.slice(2);
if (!path || (action !== "prepare" && action !== "verify")) {
  console.error("usage: prepare <bundle> | verify <bundle> <publisher>");
  process.exit(3);
}
const config = loadConfig();
const { registryId } = JSON.parse(await readFile(join(config.fixturesDir, "testnet.json"), "utf8")) as { registryId: string };
// Paths are relative to where the command was typed, not to this package.
const bundle = resolve(process.env.INIT_CWD ?? ".", path);
// The digest is trusted only after the evidence reproduces the report.
const { report } = await createEngine(config.engineBin).replay(bundle);
const entry = recordEntry(report);
if (!entry) {
  console.error("Only live reports of WebAssembly tokens can be recorded.");
  process.exit(2);
}

if (action === "prepare") {
  console.log(`This would be public and permanent:\n${JSON.stringify({ digest: report.reportDigest, ...entry }, null, 2)}`);
  console.log(`\nYour publisher address and the time are recorded too. The inspected address is not.`);
  console.log(`To record it, run:\n\n${recordCommand(report, registryId)}`);
} else {
  if (!publisher || !StrKey.isValidEd25519PublicKey(publisher)) throw new Error("publisher must be a G address");
  const server = new rpc.Server(config.rpcUrl);
  const tx = new TransactionBuilder(new Account(publisher, "0"), { fee: "100", networkPassphrase: config.passphrase })
    .addOperation(
      new Contract(registryId).call(
        "get",
        new Address(publisher).toScVal(),
        nativeToScVal(Buffer.from(report.reportDigest, "hex"), { type: "bytes" }),
      ),
    )
    .setTimeout(0)
    .build();
  const result = await server._simulateTransaction(tx);
  const value = result.results?.[0]?.xdr;
  if (result.error || !value) throw new Error(result.error ?? "the registry did not answer");
  const saved = scValToNative(xdr.ScVal.fromXDR(value, "base64")) as {
    entry: { code_hash: Uint8Array; network_id: Uint8Array; rule_version: string; token: string };
    recorded_at: bigint;
  } | null;
  if (!saved) {
    console.log("NOT RECORDED by this publisher");
    process.exit(2);
  }
  const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
  const same =
    hex(saved.entry.code_hash) === entry.code_hash &&
    hex(saved.entry.network_id) === entry.network_id &&
    saved.entry.rule_version === entry.rule_version &&
    saved.entry.token === entry.token;
  console.log(`${same ? "UNCHANGED" : "DIFFERENT"} since ${new Date(Number(saved.recorded_at) * 1000).toISOString()}`);
  process.exit(same ? 0 : 1);
}
