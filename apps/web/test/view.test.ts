import { readFileSync } from "node:fs";
import type { Report, Run } from "@emerald/sdk";
import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { readLocalBundle } from "../lib/bundle.ts";
import { pollInterval, ratio, segments, toSteps } from "../lib/view.ts";

const file = (id: string, name: string) =>
  readFileSync(new URL(`../../../fixtures/${id}/${name}`, import.meta.url), "utf8");
const report = (id: string): Report => JSON.parse(file(id, "report.json"));
const run = (status: Run["status"]) => ({ status }) as Run;

test("polling slows down after 30 s, obeys Retry-After and stops at the end", () => {
  expect(pollInterval(run("running"), 1_000, null)).toBe(2_000);
  expect(pollInterval(run("running"), 30_000, null)).toBe(5_000);
  expect(pollInterval(run("running"), 1_000, 9)).toBe(9_000);
  for (const status of ["complete", "failed", "cancelled"] as const) {
    expect(pollInterval(run(status), 0, 9)).toBe(false);
  }
});

test("steps show the recorded differences and never invent one", () => {
  expect(toSteps(report("silent-accrual")).map((s) => s.delta)).toEqual(["0", "0", "150", "150"]);
  expect(toSteps(report("missing-history")).map((s) => s.delta)).toEqual(["0", "0", null, null]);
});

test("a missing value splits the line", () => {
  expect(segments([1, 2, null, 4], (x) => x !== null)).toEqual([[1, 2], [4]]);
  expect(segments([null, null], (x) => x !== null)).toEqual([]);
});

test("chart positions stay ordered above the safe integer range", () => {
  const base = 10n ** 30n;
  expect(ratio(base + 5n, base, base + 10n)).toBe(0.5);
  expect(ratio(base, base, base)).toBe(0.5);
});

test("a local bundle passes only when every digest matches", async () => {
  const names = ["report.json", "observations.json", "events.ndjson", "manifest.json"];
  const pack = (change: (name: string, text: string) => string) =>
    new Blob([
      zipSync(
        Object.fromEntries(names.map((name) => [`b/${name}`, strToU8(change(name, file("silent-accrual", name)))])),
      ) as BlobPart,
    ]);
  expect(await readLocalBundle(pack((_, text) => text))).toMatchObject({ ok: true, report: { status: "MISMATCH" } });
  const changed = pack((name, text) => (name === "events.ndjson" ? text.replace("10002", "10003") : text));
  expect(await readLocalBundle(changed)).toEqual({ ok: false, reason: "bad" });
  expect(await readLocalBundle(new Blob(["no zip"]))).toEqual({ ok: false, reason: "bad" });
  expect(await readLocalBundle(new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]))).toEqual({ ok: false, reason: "big" });
});
