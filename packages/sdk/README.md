# emerald-sdk

TypeScript client for [Emerald](https://github.com/emirykl/emerald), which compares a Stellar token balance derived from events with the balance the contract reports at the same ledger.

The package has no runtime dependencies. It contains the report types, an API client, exact amount formatting and the JSON Schema.

```sh
npm install emerald-sdk
```

You need a running Emerald API. Use the live app on Testnet at `https://emerald-protocol.vercel.app/api`, or start your own with `docker compose up --build` or `pnpm dev` from the [repository](https://github.com/emirykl/emerald#quick-start). `pnpm dev` serves the API on port 4000. Docker Compose does not publish that port, so use the web address there: `http://localhost:3000/api`.

## Read a report

```ts
import { createClient, formatAmount } from "emerald-sdk";

const emerald = createClient({ baseUrl: "http://localhost:4000" });
const { report } = await emerald.getReport("sample-silent-accrual");

if (report.deltaRaw !== null && report.decimals !== null) {
  console.log(report.status, formatAmount(report.deltaRaw, report.decimals, "en", { sign: true }));
  // MISMATCH +150
}
```

`deltaRaw` and `indexedRaw` are `null` when the result is `INCONCLUSIVE`. Read `reasonCodes` to see why. Unknown is never reported as zero.

## Start a scan

A server ties your reports to an anonymous session cookie. Browsers keep it for you. In Node, pass a `fetch` that does:

```ts
import { createClient } from "emerald-sdk";

let cookie = "";
const emerald = createClient({
  baseUrl: "http://localhost:4000",
  fetch: async (url, init) => {
    const headers = new Headers(init?.headers);
    if (cookie) headers.set("cookie", cookie);
    const response = await fetch(url, { ...init, headers });
    cookie = response.headers.getSetCookie()[0]?.split(";")[0] ?? cookie;
    return response;
  },
});

const { network, contracts } = await emerald.info();
const [token] = contracts;
let run = await emerald.startScan(
  { network, account: token.sampleHolder, contractId: token.contractId, baselineId: token.baselineId },
  crypto.randomUUID(), // Idempotency key: reuse it when you retry the same request.
);
while (run.status === "queued" || run.status === "running") {
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  run = await emerald.getRun(run.runId);
}
if (run.reportId) console.log((await emerald.getReport(run.reportId)).report.status);
else console.error("No result:", run.status, run.errorCode);
```

Without a `baselineId` the first scan of an address only stores a starting point. Pass the report's `nextBaselineId` to the next scan to compare.

## API

| Export | Purpose |
| --- | --- |
| `createClient({ baseUrl, headers, fetch })` | `info`, `startScan`, `getRun`, `cancelRun`, `listReports`, `getReport`, `share`, `revokeShare`, `getShared`, `replaySample`, `inspectToken`, `bundleUrl`, `testUrl` |
| `EmeraldApiError` | Thrown for every HTTP error. Has `status`, `body.code` and `retryAfter` in seconds |
| `formatAmount(raw, decimals, locale, { sign })` | Formats a raw amount without converting it to a number. Locales: `en`, `tr` |
| `formatLedger(ledger, locale)`, `shortId(id)` | Display helpers |
| `compareBlock(a, b)` | Why two release reports cannot be compared, or `null` when they can |
| `recordEntry(report)`, `recordCommand(report, registryId)` | What an on-chain record would contain, and the Stellar CLI command for it. Nothing is signed or sent |
| `emerald-sdk/schema.json` | JSON Schema of every type |

Raw amounts are i128 values in decimal strings. Use `BigInt`, never `Number`.

Apache-2.0
