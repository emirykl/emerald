import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { rpcSource } from "../src/sources/rpc.ts";
import { onCleanup, recorded } from "./helpers.ts";

const PASSPHRASE = "Test network";
const { tokenId, holder } = recorded("standard");
const context = { signal: new AbortController().signal, onRetry() {} };

function observed(change: Record<string, xdr.ScVal> = {}): string {
  const fields: Record<string, xdr.ScVal> = {
    balance: nativeToScVal(850n, { type: "i128" }),
    decimals: nativeToScVal(7, { type: "u32" }),
    ledger: nativeToScVal(500, { type: "u32" }),
    network_id: nativeToScVal(Buffer.from(hash(Buffer.from(PASSPHRASE)))),
    ...change,
  };
  const entries = Object.entries(fields).map(
    ([key, val]) => new xdr.ScMapEntry({ key: nativeToScVal(key, { type: "symbol" }), val }),
  );
  return xdr.ScVal.scvMap(entries).toXDR("base64");
}

/** A stand-in for a Stellar RPC server. A method without an answer is refused. */
async function network(answers: Record<string, unknown>) {
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const { id, method } = JSON.parse(text);
    const result = answers[method];
    const body = result === undefined ? { error: { code: -32601, message: "no such method" } } : { result };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ jsonrpc: "2.0", id, ...body }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onCleanup(async () => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return rpcSource({ url, passphrase: PASSPHRASE, observerId: tokenId, backoffMs: 1 });
}
const health = { oldestLedger: 100, latestLedger: 500 };
const ledgers = { ledgers: [{ sequence: 500, hash: "ab".repeat(32) }] };

test("a live reading keeps the balance, the ledger and its hash together", async () => {
  const source = await network({
    simulateTransaction: { latestLedger: 500, results: [{ xdr: observed() }] },
    getHealth: health,
    getLedgers: ledgers,
  });
  expect(await source.observe(tokenId, holder, context)).toMatchObject({
    ok: true,
    observation: { balanceRaw: "850", decimals: 7, ledger: 500, ledgerHash: "ab".repeat(32), codeHash: null },
  });
});

test("a balance above the JavaScript safe range arrives unchanged", async () => {
  const max = 2n ** 127n - 1n;
  const source = await network({
    simulateTransaction: { latestLedger: 500, results: [{ xdr: observed({ balance: nativeToScVal(max, { type: "i128" }) }) }] },
    getHealth: health,
    getLedgers: ledgers,
  });
  const seen = await source.observe(tokenId, holder, context);
  expect(seen.ok && seen.observation.balanceRaw).toBe(max.toString());
});

test("a balance that cannot be read is never zero", async () => {
  const failing = await network({ simulateTransaction: { latestLedger: 500, error: "HostError: Error(Contract, #1)\nlog" } });
  expect(await failing.observe(tokenId, holder, context)).toEqual({
    ok: false, reason: "BALANCE_UNREADABLE", detail: "HostError: Error(Contract, #1)",
  });
  const silent = await network({ simulateTransaction: { latestLedger: 500 } });
  expect(await silent.observe(tokenId, holder, context)).toMatchObject({ ok: false, reason: "BALANCE_UNREADABLE" });
});

test("a reading from another ledger or network is refused", async () => {
  const late = await network({ simulateTransaction: { latestLedger: 501, results: [{ xdr: observed() }] } });
  expect(await late.observe(tokenId, holder, context)).toMatchObject({ ok: false, reason: "LEDGER_UNALIGNED" });

  const foreign = await network({
    simulateTransaction: { latestLedger: 500, results: [{ xdr: observed({ network_id: nativeToScVal(Buffer.alloc(32)) }) }] },
    getNetwork: { passphrase: "Another network" },
  });
  await expect(foreign.observe(tokenId, holder, context)).rejects.toMatchObject({ code: "NETWORK_MISMATCH" });
  await expect(foreign.verifyNetwork(context)).rejects.toMatchObject({ code: "NETWORK_MISMATCH" });
});

test("a ledger outside the history has no hash", async () => {
  const source = await network({ getHealth: health, getLedgers: ledgers });
  expect(await source.ledgerHash(99, context)).toBeNull();
  expect(await source.ledgerHash(501, context)).toBeNull();
  expect(await source.ledgerHash(400, context)).toBeNull(); // the server answered with another ledger
  expect(await source.ledgerHash(500, context)).toBe("ab".repeat(32));
});

test("token activity covers only the ledgers that were read", async () => {
  const event = {
    id: "0000001288490192896-0000000002", ledger: 300, txHash: "cd".repeat(32), contractId: tokenId,
    inSuccessfulContractCall: true, topic: ["AAAA"], value: "AAAA",
  };
  const cursor = `${(400n << 32n) | 0xffffffffn}-4294967295`;
  const source = await network({
    getHealth: health,
    getEvents: { events: [event, { ...event, ledger: 900 }], cursor, ...health },
    simulateTransaction: { latestLedger: 500, results: [{ xdr: nativeToScVal(7, { type: "u32" }).toXDR("base64") }] },
  });
  const activity = await source.inspect(tokenId, context);
  expect(activity).toMatchObject({ decimals: 7, fromLedger: 100, toLedger: 400 });
  expect(activity.events.map((e) => [e.ledger, e.eventIndex])).toEqual([[300, 2]]);
});
