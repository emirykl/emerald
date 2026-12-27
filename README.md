<img src="docs/images/logo.png" width="112" alt="Emerald logo: a green emerald">

# Emerald

[![CI](https://github.com/emirykl/emerald/actions/workflows/ci.yml/badge.svg)](https://github.com/emirykl/emerald/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/emerald-sdk?label=emerald-sdk&color=075E47)](https://www.npmjs.com/package/emerald-sdk)
[![License](https://img.shields.io/badge/license-Apache--2.0-075E47)](LICENSE)

**Can a wallet rebuild this Stellar token balance from its events?**

Emerald adds a token's events to a trusted starting balance, reads the balance from the contract at the same ledger, and compares the two. Every report comes with an evidence bundle that anyone can replay offline.

It only reads. It needs no wallet connection and no secret key.

Built for the [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit) hackathon. Runs on Stellar Testnet.

![A report recorded on Testnet: the events add up to 700 shares, the contract reports 850](docs/images/report.jpg)

**[Open the live app](https://emerald-protocol.vercel.app)** · [Watch the 38 second introduction](https://youtu.be/gkiUSNQNz24) · [`emerald-sdk` on npm](https://www.npmjs.com/package/emerald-sdk)

**Understand:** [Why](#why) · [Screens](#screens) · [Results](#results) · [How it works](#how-it-works) · [A recorded example](#a-recorded-example) · [Limits](#limits)

**Use:** [Quick start](#quick-start) · [Five minute tour](#five-minute-tour) · [CLI and CI](#replay-a-report) · [SDK](#typescript-sdk) · [API](#http-api) · [MCP](#mcp-server) · [Troubleshooting](#troubleshooting)

**Inspect:** [On Testnet](#on-testnet) · [Security and privacy](#security-and-privacy) · [Measurements](#measurements) · [Tests](#tests) · [Repository](#repository)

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

## Screens

| Scan | Lab |
| --- | --- |
| ![The scan page with a token field and a green emerald](docs/images/scan.jpg) | ![The lab page with a scenario, a run button and the expected result](docs/images/lab.jpg) |
| Choose a sample or enter a contract and an address | Run a scenario, compare two token versions, check a bundle in your browser |

A report shows both balances, the first ledger that differs, every step and the evidence behind it.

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

Use the [live app](https://emerald-protocol.vercel.app) on Stellar Testnet, or run your own copy with Docker:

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

### Five minute tour

1. Open http://localhost:3000/scan, keep **Emerald LP · Missing event**, then choose **Use sample address** and **Compare**. The events give 700, the contract 850.
2. In **Steps**, look at the row **No event**. That is where the balances separate.
3. Choose **Download evidence**. The zip file contains everything the result is based on.
4. Open **Lab**, go to **Check a bundle** and select that file. Your browser checks the digests and uploads nothing.
5. In **Compare versions**, put **Missing event** before and **Fixed version** after. The fixed token publishes the missing `mint` and both sides read 850.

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

### How Emerald uses Stellar

| Part of Stellar | Use |
| --- | --- |
| Soroban contracts | An observer that returns balance and ledger from one call, an optional report registry, and the demo tokens |
| `simulateTransaction` | Runs the observer without submitting a transaction |
| `getEvents` | The token's history, page by page |
| `getLedgers` | The hash of the ledger a reading was taken at, which reveals a network reset |
| Raw XDR | Events are stored as the server returned them and decoded in Rust |
| Token interface | `balance`, `decimals`, and the `transfer`, `mint`, `burn` and `clawback` events |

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

## A recorded example

The demo starts with 1,000 shares, sends 200, accrues 150 and sends 100. This is what happened on Testnet on 27 December 2026 with a token that publishes no event for the accrual:

| Ledger | Action | Transaction | Events say | Contract says | Difference |
| --- | --- | --- | --- | --- | --- |
| 6,462,845 | Starting balance | [`b71047…2502`](https://stellar.expert/explorer/testnet/tx/b71047ff4653840ec4e8b383dbf64627481739af4ea97f999e11db9d18632502) | 1,000 | 1,000 | 0 |
| 6,462,846 | Send 200 | [`5624f5…9398`](https://stellar.expert/explorer/testnet/tx/5624f50160bf1fcaaca5fb588bf5406354d1d06f01095df1dbac561f7c089398) | 800 | 800 | 0 |
| 6,462,847 | Accrue 150, **no event** | [`932245…08cb`](https://stellar.expert/explorer/testnet/tx/9322457b84e99951245f4a9d684f70c714eed08b5c4e207093129a87b3a408cb) | 800 | 950 | **+150** |
| 6,462,848 | Send 100 | [`4e3d96…d5a0`](https://stellar.expert/explorer/testnet/tx/4e3d9668bfaafa94cddac7ebd9a34c565137a2f883106a2955d1e7aa8e8bd5a0) | 700 | 850 | **+150** |

The later transfer is correct in both records, so the difference stays at 150 shares. Nothing in the event stream points to it.

Six bundles are part of the repository:

| Bundle | Token | Events | Contract | Result |
| --- | --- | --- | --- | --- |
| `silent-accrual` | accrues without an event | 700 | 850 | MISMATCH +150 |
| `compliant-accrual` | publishes the missing `mint` | 850 | 850 | MATCH |
| `standard` | plain `mint` | 850 | 850 | MATCH |
| `missing-history` | one ledger of events is missing | unknown | 850 | INCONCLUSIVE |
| `testnet-silent-accrual` | recorded on Testnet | 700 | 850 | MISMATCH +150 |
| `testnet-compliant-accrual` | recorded on Testnet | 850 | 850 | MATCH |

The first four come from running the contracts in the Soroban test host.

### On Testnet

| Contract | Address | Source |
| --- | --- | --- |
| Observer | [`CCH2NW…TDYHHW`](https://stellar.expert/explorer/testnet/contract/CCH2NWSNUA45CLNY3CDSGFIJ6ZFQUT5Z6763UUMATPYHPLEELPTDYHHW) | [`contracts/observer`](contracts/observer) |
| Report registry | [`CAHU3A…3SAJWQ`](https://stellar.expert/explorer/testnet/contract/CAHU3AHNZRCHOWBU4NB6YTQB4XR6RGAMU2IIROLRNE7NQ3R2JR3SAJWQ) | [`contracts/registry`](contracts/registry) |
| Token without the event | [`CCRDJE…WY2SPH`](https://stellar.expert/explorer/testnet/contract/CCRDJETWTSTPETQ4FCMM2VKZO7ISETU2R3YHIL4LZ4S5P4JXHBWY2SPH) | [`contracts/fixtures/silent-accrual`](contracts/fixtures/silent-accrual) |
| Corrected token | [`CB4TNX…KYHOLS`](https://stellar.expert/explorer/testnet/contract/CB4TNXLR26S6IJLLVVEMUDSBSBQMDQQSQTLBBYLUA2OGTWCCQAKYHOLS) | [`contracts/fixtures/compliant-accrual`](contracts/fixtures/compliant-accrual) |

[`fixtures/testnet.json`](fixtures/testnet.json) lists every transaction. The report digest of version 1.0.0 was recorded in the registry in [`3a85fb…5248`](https://stellar.expert/explorer/testnet/tx/3a85fbce21f5575d46707c547c79d92441ff3b7ee4f22ee5a87642c8104a5248).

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

A changed bundle is refused:

| Change | Outcome |
| --- | --- |
| A file is edited | `BUNDLE_MODIFIED`, exit 3 |
| The report is edited and its digest updated | `REPORT_MISMATCH`, exit 3 |
| Evidence and report are both rebuilt | Accepted, because digests do not show who produced a bundle |

`emerald template <bundle>` prints a Rust regression test for a recognized scenario. To replay a bundle in your own repository's CI, start from [`examples/github-actions/emerald.yml`](examples/github-actions/emerald.yml).

## TypeScript SDK

[`emerald-sdk`](https://www.npmjs.com/package/emerald-sdk) contains the report types, an API client, exact amount formatting and the JSON Schema. It has no runtime dependencies.

```sh
npm install emerald-sdk
```

The client talks to an Emerald API. Use the live app at `https://emerald-protocol.vercel.app/api`, or run your own. This example uses `pnpm dev`. With Docker Compose the address is `http://localhost:3000/api`.

```ts
import { createClient, formatAmount } from "emerald-sdk";

const emerald = createClient({ baseUrl: "http://localhost:4000" });
const { report } = await emerald.getReport("sample-silent-accrual");
console.log(report.status, formatAmount(report.deltaRaw!, report.decimals!, "en", { sign: true }));
// MISMATCH +150
```

| Export | Purpose |
| --- | --- |
| `createClient` | Typed client for the HTTP API |
| `EmeraldApiError` | Error with the status and code of a failed request |
| `formatAmount`, `formatLedger`, `shortId` | Exact amounts without floating point, ledger numbers and shortened addresses |
| `compareBlock` | Says whether two reports can be compared, and why not |
| `recordEntry`, `recordCommand` | Prepare the optional on-chain record |
| `emerald-sdk/schema.json` | JSON Schema of every request and response |

`deltaRaw` is `null` when the result is INCONCLUSIVE. See [packages/sdk](packages/sdk/README.md) for a complete scan from Node.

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

| Tool | Purpose |
| --- | --- |
| `verify_balance` | Scan an address and return the result. The first reading of an address stores a starting point |
| `inspect_token` | List the event kinds a token published recently, and how many Emerald cannot interpret |
| `get_report` | Read a sample or a report of this session |

Answers go to your model provider, so holder addresses are shortened by default.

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

## Security and privacy

- Emerald never asks for a key and never signs. Addresses starting with `S` are refused before anything is stored.
- Reports belong to an anonymous session cookie. The database keeps only its hash, and reports are deleted after 24 hours.
- A shared link shows a redacted summary and can be revoked.
- Tokens are treated as hostile input: event size, page count and claimed decimals are limited.
- The containers run read-only, without Linux capabilities. Only the web port is published, and only on your machine.

[docs/architecture.md](docs/architecture.md#security) lists the settings for a public server and explains the content security policy.

## Measurements

| Scan | Runs | 95th percentile |
| --- | --- | --- |
| Recorded data | 40 | 0.04 s |
| Live Testnet, a few hundred ledgers | 20 | 1.96 s |

Taken on one laptop on 22 December 2026. Longer ranges need more pages. [docs/architecture.md](docs/architecture.md#measurements) has the page load times.

## Tests

```sh
cargo test --workspace   # accounting rules, contracts, exit codes, tampering
pnpm lint
pnpm typecheck
pnpm test                # schema, SDK, API, store, RPC paging, MCP, view logic
pnpm build && pnpm e2e   # browser flows at 320, 390, 768 and 1440 px
pnpm testnet:smoke       # live scans, reported separately
```

The browser tests need `pnpm --filter @emerald/web exec playwright install chromium` once. Set `TEST_DATABASE_URL` to run the store tests on PostgreSQL. **They empty that database.**

## Troubleshooting

| You see | Do this |
| --- | --- |
| Port 3000 is taken | `WEB_PORT=3100 docker compose up --build` |
| `BASELINE_MISSING` after a first scan | Expected. The scan stored a starting point. Scan the address again after its next change |
| `HISTORY_GAP` on a live scan of the demo tokens | The recording is older than the RPC history. Run `pnpm testnet:demo` |
| `Build the engine first` | `pnpm engine` |
| `pnpm` reports another version | `npm install --global pnpm@12.30.1` |

## Limits

- Testnet only. The public RPC server keeps about seven days of events. An older starting point gives INCONCLUSIVE, so the live demo has to be recorded again with `pnpm testnet:demo`. Saved bundles keep working.
- A new address needs two readings. The first one only stores the starting point.
- Supported events are `transfer`, `mint`, `burn` and `clawback`. `approve`, `set_admin` and `set_authorized` are known to have no balance effect. Any other event that names the inspected address gives INCONCLUSIVE. This includes `fee`, so most accounts holding native XLM cannot be reconciled.
- M and W addresses are refused.
- Digests show that a bundle is unchanged. They do not show who produced it.
- The fixture tokens are small test contracts without allowances. Do not use them as a token template.

## License

[Apache-2.0](LICENSE)
