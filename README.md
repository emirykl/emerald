# Emerald

[![CI](https://github.com/emirykl/emerald/actions/workflows/ci.yml/badge.svg)](https://github.com/emirykl/emerald/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/emerald-sdk?label=emerald-sdk&color=075E47)](https://www.npmjs.com/package/emerald-sdk)
[![License](https://img.shields.io/badge/license-Apache--2.0-075E47)](LICENSE)

**Can a wallet rebuild this Stellar token balance from its events?**

Emerald adds a token's events to a trusted starting balance, reads the balance from the contract at the same ledger, and compares the two. Every report comes with an evidence bundle that anyone can replay offline.

It only reads. It needs no wallet connection and no secret key.

![A report recorded on Testnet: the events add up to 700 shares, the contract reports 850](docs/images/report.jpg)

[Watch the 38 second introduction](https://youtu.be/gkiUSNQNz24) · [`emerald-sdk` on npm](https://www.npmjs.com/package/emerald-sdk)

[Why](#why) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Demo](#the-demo-scenario) · [CLI and CI](#replay-a-report) · [SDK](#typescript-sdk) · [API](#http-api) · [Limits](#limits)

## Why

Wallets and indexers usually derive balances from `transfer`, `mint`, `burn` and `clawback` events. A token can follow the standard interface and still change balances without publishing an event, for example when shares accrue. The derived balance is then wrong, and nothing in the event stream says so. The Stellar Wallet Backend team describes such a case in [issue 610](https://github.com/stellar/wallet-backend/issues/610).

Emerald makes that difference visible before a token is released or listed:

| You are | You learn |
| --- | --- |
| A token developer | Whether your events explain every balance change, with a failing test if they do not |
| A wallet or index developer | Whether you can derive this token's balance or must read it from the contract |
| A token holder | Whether the two sources agree for your address |

## Ways to use it

| You want to | Use |
| --- | --- |
| Check an address in the browser | The [web app](#quick-start) |
| Replay a report offline or fail a build | The [`emerald` CLI](#replay-a-report) and the [workflow example](examples/github-actions/emerald.yml) |
| Read reports from your own code | [`emerald-sdk`](#typescript-sdk) on npm, or the [HTTP API](#http-api) |
| Ask from an AI assistant | The read-only [MCP server](#mcp-server) |

## Results

| Result | Meaning | Exit code |
| --- | --- | --- |
| **MATCH** | The history is complete and both balances are equal | 0 |
| **MISMATCH** | The history is complete and the balances differ | 1 |
| **INCONCLUSIVE** | Evidence is missing or cannot be read. A reason code says what | 2 |

A technical failure, such as an unreachable server or a modified bundle, is not a result. The CLI exits with 3.

What to do with each result:

| Result | Token developer | Wallet or index developer |
| --- | --- | --- |
| **MATCH** | Events explain the balance in this range. Keep the bundle as a regression test | Deriving the balance worked for this address and range |
| **MISMATCH** | Open the first ledger that differs. Publish the missing event, or document that shares change by design | Read this balance from the contract |
| **INCONCLUSIVE** | Read the reason code, then scan again from a newer starting point | Do not decide yet |

A result covers one address, one contract and one ledger range. A difference does not prove a vulnerability or a loss: a legitimate share model can cause it.

## Quick start

With Docker:

```sh
git clone https://github.com/emirykl/emerald.git
cd emerald
docker compose up --build
```

Open http://localhost:3000 and choose a sample report. This mode uses recorded data and needs no network after the build. Set `WEB_PORT` if port 3000 is taken.

For live scans on Stellar Testnet:

```sh
APP_MODE=testnet docker compose up --build
```

### Without Docker

Needs Node 22.12+, pnpm 12.30.1 (`npm install --global pnpm@12.30.1`) and [rustup](https://rustup.rs). `rust-toolchain.toml` pins the Rust version.

```sh
pnpm install
pnpm engine     # builds target/cli/emerald
pnpm dev        # API on 4000, web on 3000, in-process database
```

Copy `.env.example` to `.env` to change a setting. It describes each one.

## How it works

```mermaid
flowchart LR
  user[Address and contract] --> web[Web<br>Next.js]
  mcp[MCP server] --> api
  web --> api[API<br>Fastify]
  api --> db[(PostgreSQL<br>queue and evidence)]
  db --> worker[Worker]
  rpc[Stellar RPC<br>or recorded data] --> worker
  worker --> engine[Rust engine<br>all accounting rules]
  engine --> bundle[Evidence bundle]
  bundle --> report[Web report]
  bundle --> cli[CLI and CI replay]
```

A scan has four steps:

1. **Start.** Take a stored reading `B0` of the balance at ledger `L0`. An address without one gets its first reading now and can be compared next time.
2. **Read the contract.** Simulate the [observer contract](contracts/observer/src/lib.rs). One call returns the balance and the ledger it was read at, so the pair `B1`, `L1` cannot come from two different states.
3. **Collect events.** Page through `getEvents` for `(L0, L1]`: events at `L0` are out, events at `L1` are in. Each page, its cursor and the running total are committed together, so a crashed scan resumes where it stopped.
4. **Compare.** The Rust engine decodes the raw XDR and computes:

```
index      = B0 + received + minted − sent − burned − clawed back
difference = B1 − index
```

All amounts are i128 with checked arithmetic. JSON carries them as decimal strings, and TypeScript uses `BigInt`.

### What keeps a result honest

- **One rule set.** The web app, the CLI and CI run the same engine binary. TypeScript never decides a status.
- **Unknown is not zero.** A gap in the history, an unreadable balance or an unknown event that names the address gives INCONCLUSIVE, never a guess.
- **An empty page is not the end.** RPC scans a limited number of ledgers per request. Emerald reads the cursor to see how far it got and continues until it covers `L1`.
- **Two independent totals.** The worker's running total must equal the engine's own sum, or the run fails.
- **Replay does not trust the report.** The CLI checks the file digests, recomputes the result from the evidence, and only then compares it with the saved report.

### Reason codes

| Code | Meaning |
| --- | --- |
| `BASELINE_MISSING` | There is no trusted starting balance yet |
| `BALANCE_UNREADABLE` | The contract did not return a balance |
| `NETWORK_MISMATCH` | A reading belongs to another network |
| `LEDGER_UNALIGNED` | The two readings do not form one ledger range |
| `SOURCE_BEHIND` | The event source has not reached `L1` |
| `HISTORY_GAP` | Events in the range are missing |
| `FORMAT_UNKNOWN` | An event may affect the balance but cannot be interpreted |
| `DELTA_NONZERO` | The evidence is complete and the balances differ. The only code of a MISMATCH |

[docs/architecture.md](docs/architecture.md) covers the engine, the queue, security, measurements and the differences from the PRD.

## The demo scenario

Start with 1,000 shares, send 200, accrue 150, send 100.

| Bundle | Token | Index | Contract | Result |
| --- | --- | --- | --- | --- |
| `silent-accrual` | accrues without an event | 700 | 850 | MISMATCH +150 |
| `compliant-accrual` | publishes the missing `mint` | 850 | 850 | MATCH |
| `standard` | plain `mint` | 850 | 850 | MATCH |
| `missing-history` | one ledger of events is missing | unknown | 850 | INCONCLUSIVE |

These four come from running the contracts in the Soroban test host. The next two were recorded on Testnet on 22 December 2026:

| Bundle | Contract | Result |
| --- | --- | --- |
| `testnet-silent-accrual` | [`CCL76L…IN5UPX`](https://stellar.expert/explorer/testnet/contract/CCL76LP6XTLFQFM3PKFDOSXFYGUXIYADLAB3YXGWGNGHGWGNTYIN5UPX) | MISMATCH +150 |
| `testnet-compliant-accrual` | [`CAZXZT…LDYFUP`](https://stellar.expert/explorer/testnet/contract/CAZXZTWLFQCYFFC6EX3CNTE2PYJSRDUL4ZSMIKIRAGUJARWGTILDYFUP) | MATCH |

The accrual that publishes no event is transaction [`541153…6a58`](https://stellar.expert/explorer/testnet/tx/541153ea9ee0a0745a35f90cee722e593b73c0ef4108af08d725eb9b05e16a58). `fixtures/testnet.json` lists every transaction and the observer contract.

## Replay a report

```sh
target/cli/emerald replay fixtures/silent-accrual/report.json
```

```
MISMATCH
  index     700
  contract  850
  delta     150
  ledgers   (10001, 10004]
  first difference after ledger 10002, by ledger 10003
  reasons   DELTA_NONZERO
```

The command never uses the network. Its exit code is the one in [Results](#results). Add `--json` for the full report.

A bundle is a folder of four files:

| File | Content |
| --- | --- |
| `report.json` | The result, every balance movement and the coverage of the history |
| `observations.json` | The contract readings |
| `events.ndjson` | The raw events, one per line, as the source returned them |
| `manifest.json` | Network, range, versions and the SHA-256 of the other three |

`emerald template <bundle>` prints a Rust regression test for a recognized scenario. To replay a bundle in your own repository's CI, start from [`examples/github-actions/emerald.yml`](examples/github-actions/emerald.yml).

## TypeScript SDK

[`emerald-sdk`](https://www.npmjs.com/package/emerald-sdk) contains the report types, an API client, exact amount formatting and the JSON Schema. It has no runtime dependencies.

```sh
npm install emerald-sdk
```

The client talks to an Emerald API that you run yourself. There is no public server. This example uses `pnpm dev`. With Docker Compose the address is `http://localhost:3000/api`.

```ts
import { createClient, formatAmount } from "emerald-sdk";

const emerald = createClient({ baseUrl: "http://localhost:4000" });
const { report } = await emerald.getReport("sample-silent-accrual");
console.log(report.status, formatAmount(report.deltaRaw!, report.decimals!, "en"));
```

| Export | Purpose |
| --- | --- |
| `createClient` | Typed client for the HTTP API |
| `EmeraldApiError` | Error with the status and code of a failed request |
| `formatAmount`, `formatLedger`, `shortId` | Exact amounts without floating point, ledger numbers and shortened addresses |
| `compareBlock` | Says whether two reports can be compared, and why not |
| `recordEntry`, `recordCommand` | Prepare the optional on-chain record |
| `emerald-sdk/schema.json` | JSON Schema of every request and response |

See [packages/sdk](packages/sdk/README.md) for scans and sessions.

## HTTP API

| Route | Purpose |
| --- | --- |
| `GET /v1/info` | Network and known contracts |
| `POST /v1/scans` | Start a scan. Send an `Idempotency-Key` header to retry safely |
| `GET /v1/scans/{id}` | Status of a scan and its report id |
| `POST /v1/scans/{id}/cancel` | Stop a scan |
| `GET /v1/reports` | Your reports and the samples |
| `GET /v1/reports/{id}` | One report |
| `GET /v1/reports/{id}/bundle` | Evidence bundle as a zip file |
| `GET /v1/reports/{id}/test` | Rust test of a sample |
| `POST`, `DELETE /v1/reports/{id}/share` | Create or revoke a link to a redacted summary |
| `GET /v1/shared/{token}` | The redacted summary |
| `GET /v1/tokens/{id}` | Event kinds a token published recently |
| `POST /v1/replays` | Replay a sample on the server |
| `GET /v1/metrics` | Run counts and times |

Reports belong to an anonymous session cookie and are deleted after 24 hours. Request and response types are in [`schema/emerald.schema.json`](schema/emerald.schema.json).

## MCP server

With the API running, register this command in your MCP client. Its working directory must be this repository.

```sh
pnpm mcp    # EMERALD_API_URL defaults to http://127.0.0.1:4000
```

The tools are `verify_balance`, `inspect_token` and `get_report`. Answers go to your model provider, so holder addresses are shortened by default.

## Record a report on-chain (optional)

```sh
pnpm report:onchain prepare fixtures/testnet-silent-accrual
pnpm report:onchain verify fixtures/testnet-silent-accrual <publisher G address>
```

`prepare` replays the bundle, shows what would become public and prints a command. It sends nothing. You sign with your own key in Stellar CLI. A record cannot be deleted.

## Repository

| Path | Content |
| --- | --- |
| [`crates/engine`](crates/engine) | Accounting rules, XDR decoding, bundles and the `emerald` CLI |
| [`contracts`](contracts) | Observer, report registry and demo tokens |
| [`services/api`](services/api) | HTTP API, queue, worker and RPC adapter |
| [`apps/web`](apps/web) | Scan, report and lab screens |
| [`packages/sdk`](packages/sdk) | `emerald-sdk`, published on npm |
| [`packages/mcp`](packages/mcp) | MCP server |
| [`schema`](schema) | JSON Schema shared by the engine, the API and the SDK |
| [`fixtures`](fixtures) | Recorded evidence bundles |

## Tests

```sh
cargo test --workspace   # accounting rules, contracts, exit codes, tampering
pnpm typecheck
pnpm test                # schema, SDK, API, store, RPC paging, MCP, view logic
pnpm build && pnpm e2e   # browser flows at 320, 390, 768 and 1440 px
pnpm testnet:smoke       # live scans, reported separately
```

The browser tests need `pnpm --filter @emerald/web exec playwright install chromium` once. Set `TEST_DATABASE_URL` to run the store tests on PostgreSQL. **They empty that database.**

## Limits

- Testnet only. The public RPC server keeps about seven days of events. An older starting point gives INCONCLUSIVE, so the live demo has to be recorded again with `pnpm testnet:demo`. Saved bundles keep working.
- A new address needs two readings. The first one only stores the starting point.
- Supported events are `transfer`, `mint`, `burn` and `clawback`. `approve`, `set_admin` and `set_authorized` are known to have no balance effect. Any other event that names the inspected address gives INCONCLUSIVE. This includes `fee`, so most accounts holding native XLM cannot be reconciled.
- M and W addresses are refused.
- Digests show that a bundle is unchanged. They do not show who produced it.
- The fixture tokens are small test contracts without allowances. Do not use them as a token template.

## License

[Apache-2.0](LICENSE)
