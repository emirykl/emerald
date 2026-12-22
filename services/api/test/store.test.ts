import { expect, test } from "vitest";
import { openDb } from "../src/db.ts";
import type { EventPage } from "../src/sources/types.ts";
import { createStore, LeaseLost, type RunRow } from "../src/store.ts";
import { onCleanup, recorded } from "./helpers.ts";

const report = recorded("standard");
const scan = {
  networkId: report.network.id,
  account: report.holder,
  contractId: report.tokenId,
  baselineId: null,
};

/** PostgreSQL when TEST_DATABASE_URL is set, otherwise PGlite. */
async function setup() {
  const db = await openDb(process.env.TEST_DATABASE_URL ?? null);
  onCleanup(() => db.close());
  if (process.env.TEST_DATABASE_URL) await db.query("TRUNCATE runs, snapshots, events CASCADE");
  return { db, store: createStore(db, { retentionHours: 24, maxOpenRuns: 100 }) };
}
type Store = Awaited<ReturnType<typeof setup>>["store"];

let counter = 0;
async function create(store: Store, ownerId = "owner"): Promise<RunRow> {
  const created = await store.createRun({ ...scan, ownerId, idempotencyKey: `key-${counter++}` });
  if (created.kind !== "run") throw new Error(created.kind);
  return created.run;
}

function page(id: string, amount: bigint): [EventPage, Parameters<Store["savePage"]>[2]] {
  const event = {
    eventId: id, ledger: 10_002, txHash: "t", eventIndex: 0, contractId: report.tokenId,
    successful: true, topicsXdr: ["AA=="], valueXdr: "AA==",
  };
  const record = { eventId: id, kind: "mint", from: null, to: report.holder, amountRaw: String(amount), muxedId: "18446744073709551615" };
  return [
    { events: [event], cursor: id, coveredThrough: 10_002, oldestLedger: 1, latestLedger: 10_004, gaps: [] },
    [record],
  ];
}

test("a page is applied once even when it is delivered twice", async () => {
  const { store } = await setup();
  await create(store);
  const run = (await store.claim(60))!;
  const big = 9_007_199_254_740_993n;
  await store.savePage(run, ...page("e1", big), "1000");
  const after = await store.savePage(run, ...page("e1", big), "1000");
  expect(after.indexed_partial).toBe(String(big + 1000n));
  expect(await store.runEvents(run.id)).toHaveLength(1);
});

test("concurrent claims never hand out the same run", async () => {
  const { store } = await setup();
  for (let i = 0; i < 6; i++) await create(store, `owner-${i}`);
  const claims = await Promise.all(Array.from({ length: 10 }, () => store.claim(60)));
  const ids = claims.filter((run) => run !== null).map((run) => run.id);
  expect(ids).toHaveLength(6);
  expect(new Set(ids).size).toBe(6);
});

test("concurrent identical requests create one run", async () => {
  const { store } = await setup();
  const runs = await Promise.all(Array.from({ length: 8 }, () => create(store)));
  expect(new Set(runs.map((run) => run.id)).size).toBe(1);
});

test("a run resumes from its cursor and the old worker loses its lease", async () => {
  const { store } = await setup();
  await create(store);
  const first = (await store.claim(0))!;
  await store.savePage(first, ...page("e1", 5n), "1000");
  await new Promise((resolve) => setTimeout(resolve, 20));
  const second = (await store.claim(60))!;
  expect(second).toMatchObject({ id: first.id, cursor: "e1", indexed_partial: "1005" });
  await expect(store.savePage(first, ...page("e2", 5n), "1000")).rejects.toBeInstanceOf(LeaseLost);
  expect(await store.renew(first, 60)).toBe(false);
});

test("cancelling is idempotent and stops further writes", async () => {
  const { store } = await setup();
  await create(store);
  const run = (await store.claim(60))!;
  expect((await store.cancelRun(run.id, "stranger"))).toBeNull();
  expect((await store.cancelRun(run.id, "owner"))!.status).toBe("cancelled");
  expect((await store.cancelRun(run.id, "owner"))!.status).toBe("cancelled");
  await expect(store.savePage(run, ...page("e1", 5n), "1000")).rejects.toBeInstanceOf(LeaseLost);
  expect(await store.claim(60)).toBeNull();
});

test("expiry keeps evidence that another run still uses", async () => {
  const { db, store } = await setup();
  await create(store, "a");
  await create(store, "b");
  const [a, b] = [(await store.claim(60))!, (await store.claim(60))!];
  await store.savePage(a, ...page("shared", 5n), "0");
  await store.savePage(b, ...page("shared", 5n), "0");
  await store.savePage(a, ...page("only-a", 5n), "0");
  await db.query("UPDATE runs SET expires_at = now() - interval '1 second' WHERE id = $1", [a.id]);
  expect(await store.getRun(a.id, "a")).toBeNull();
  expect(await store.sweep()).toBe(1);
  expect((await db.query("SELECT event_id FROM events")).map((e) => e.event_id)).toEqual(["shared"]);
});

test("amounts outside i128 are refused by the database", async () => {
  const { store } = await setup();
  await create(store);
  const run = (await store.claim(60))!;
  await expect(store.savePage(run, ...page("e1", 2n ** 127n), "0")).rejects.toThrow();
});
