import { readdirSync, readFileSync } from "node:fs";
import Ajv from "ajv";
import { expect, test } from "vitest";
import schema from "../../../schema/emerald.schema.json" with { type: "json" };
import { compareBlock, createClient, EmeraldApiError, formatAmount, recordCommand, type Report } from "../src/index.ts";

const root = new URL("../../../fixtures/", import.meta.url);
const bundles = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const read = (id: string, file: string) => readFileSync(new URL(`${id}/${file}`, root), "utf8");
const report = (id: string): Report => JSON.parse(read(id, "report.json"));

test.each(bundles)("bundle %s follows the shared schema", (id) => {
  const ajv = new Ajv({ strict: false, allErrors: true }).addSchema(schema, "s");
  const check = (def: string, value: unknown) => {
    const validate = ajv.getSchema(`s#/$defs/${def}`)!;
    expect(validate(value), JSON.stringify(validate.errors)).toBe(true);
  };
  check("Report", report(id));
  check("Manifest", JSON.parse(read(id, "manifest.json")));
  check("Observations", JSON.parse(read(id, "observations.json")));
  for (const line of read(id, "events.ndjson").trim().split("\n")) check("RawEvent", JSON.parse(line));
});

test("amounts keep every digit in both locales", () => {
  expect(formatAmount("1000250", 3, "tr")).toBe("1.000,25");
  expect(formatAmount("1000250", 3, "en")).toBe("1,000.25");
  expect(formatAmount("9007199254740993", 0, "en")).toBe("9,007,199,254,740,993");
  expect(formatAmount("-5", 7, "en")).toBe("−0.0000005");
  expect(formatAmount("150", 0, "tr", { sign: true })).toBe("+150");
  expect(formatAmount("0", 7, "tr", { sign: true })).toBe("0");
});

test("releases compare only on identical inputs and rules", () => {
  const before = report("silent-accrual");
  const after = report("compliant-accrual");
  expect(compareBlock(before, after)).toBeNull();
  expect(compareBlock(before, report("standard"))).toBe("INPUTS");
  expect(compareBlock(before, { ...after, ruleVersion: "2.0" })).toBe("RULE_VERSION");
  expect(compareBlock(before, { ...after, scenario: null })).toBe("NO_SCENARIO");
});

test("client surfaces the error body and Retry-After", async () => {
  const client = createClient({
    fetch: async () =>
      new Response(JSON.stringify({ code: "RATE_LIMITED", message: "slow down" }), {
        status: 429,
        headers: { "retry-after": "7" },
      }),
  });
  const error = await client.info().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(EmeraldApiError);
  expect(error).toMatchObject({ status: 429, retryAfter: 7, body: { code: "RATE_LIMITED" } });
});

test("an on-chain record leaves out the holder and refuses unsafe values", () => {
  const live = report("testnet-silent-accrual");
  const command = recordCommand(live, live.tokenId)!;
  expect(command).toContain(live.reportDigest);
  expect(command).not.toContain(live.holder);
  expect(recordCommand(report("silent-accrual"), live.tokenId)).toBeNull();
  expect(recordCommand({ ...live, ruleVersion: "1.0'; rm" }, live.tokenId)).toBeNull();
});

test("a token that claims absurd decimals cannot stall the page", () => {
  expect(formatAmount("850", 4_294_967_295, "en", { sign: true })).toBe("+850e-4294967295");
  expect(formatAmount("-1", 38, "en")).toBe(`−0.${"0".repeat(37)}1`);
});

test("the client sends each call to its own route", async () => {
  const seen: string[] = [];
  const client = createClient({
    baseUrl: "/api",
    fetch: async (url, init) => {
      seen.push(`${init?.method} ${String(url)}`);
      expect(init?.cache).toBe("no-store");
      return init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({});
    },
  });
  await client.startScan({ network: "fixture", account: "a", contractId: "c" }, "key");
  await client.getRun("a/b");
  await client.cancelRun("r");
  await client.listReports();
  await client.getReport("p");
  await client.share("p");
  expect(await client.revokeShare("p")).toBeUndefined();
  await client.getShared("t");
  await client.replaySample("s");
  await client.inspectToken("c");
  expect(seen).toEqual([
    "POST /api/v1/scans", "GET /api/v1/scans/a%2Fb", "POST /api/v1/scans/r/cancel", "GET /api/v1/reports",
    "GET /api/v1/reports/p", "POST /api/v1/reports/p/share", "DELETE /api/v1/reports/p/share",
    "GET /api/v1/shared/t", "POST /api/v1/replays", "GET /api/v1/tokens/c",
  ]);
  expect([client.bundleUrl("p"), client.testUrl("p")]).toEqual(["/api/v1/reports/p/bundle", "/api/v1/reports/p/test"]);
});

test("an answer that is not JSON is still a clear error", async () => {
  const client = createClient({ fetch: async () => new Response("<html>", { status: 502 }) });
  await expect(client.info()).rejects.toMatchObject({ status: 502, retryAfter: null, body: { code: "UNAVAILABLE" } });
});
