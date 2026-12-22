# @emerald/sdk

```ts
import { createClient, formatAmount } from "@emerald/sdk";

const emerald = createClient({ baseUrl: "http://localhost:4000" });
const { report } = await emerald.getReport("sample-silent-accrual");
console.log(report.status, formatAmount(report.deltaRaw!, report.decimals!, "en"));
```

Raw amounts are decimal strings. Use `BigInt`, never `Number`. Outside a browser, pass a `fetch` that keeps the session cookie to read your own reports. `@emerald/sdk/schema.json` is the JSON Schema.
