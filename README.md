# Emerald

Emerald tests whether a wallet can reconstruct a Stellar token balance from its events. It adds events to a trusted starting balance, reads the contract balance at the same ledger, and reports one of three results: **MATCH**, **MISMATCH** or **INCONCLUSIVE**. Every report comes with an evidence bundle that anyone can replay offline.

It only reads. It needs no wallet connection and no secret key.

## Run it

```sh
docker compose up --build
```

Open http://localhost:3000, or set `WEB_PORT` if that port is taken. This uses recorded sample data and PostgreSQL. For live Testnet scans:

```sh
APP_MODE=testnet docker compose up --build
```

### Without Docker

Needs Node 22.12+, pnpm 12.30.1 and rustup (the Rust version is pinned in `rust-toolchain.toml`).

```sh
pnpm install
pnpm engine     # builds target/cli/emerald
pnpm dev        # API on 4000, web on 3000, in-process database
```

`.env.example` lists every setting.

## Replay a report

```sh
target/cli/emerald replay fixtures/silent-accrual/report.json
```

The command checks file digests, recomputes the result from the evidence and compares it with the saved report. It never uses the network.

| Exit code | Meaning |
| --- | --- |
| 0 | Match |
| 1 | Difference |
| 2 | Not enough data |
| 3 | Technical failure, including a modified bundle |

`emerald template <bundle>` prints a Rust regression test for a recognized scenario. `examples/github-actions/emerald.yml` runs a replay in another repository's CI.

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

A 90 second walkthrough is in [docs/demo/emerald-demo.mp4](docs/demo/emerald-demo.mp4).

## Record a report on-chain (optional)

```sh
pnpm report:onchain prepare fixtures/testnet-silent-accrual
pnpm report:onchain verify fixtures/testnet-silent-accrual <publisher G address>
```

`prepare` replays the bundle, shows what would become public and prints a command. It sends nothing. You sign with your own key in Stellar CLI. A record cannot be deleted.

## Use it from an AI assistant (MCP)

With the API running, register this command in your MCP client. Its working directory must be this repository.

```sh
pnpm mcp    # EMERALD_API_URL defaults to http://127.0.0.1:4000
```

The tools are `verify_balance`, `inspect_token` and `get_report`. Answers go to your model provider, so addresses are shortened by default.

## Tests

```sh
cargo test --workspace   # accounting rules, contracts, exit codes, tampering
pnpm typecheck
pnpm test                # schema, SDK, API, store, RPC paging, MCP, view logic
pnpm build && pnpm e2e   # browser flows at 320, 390, 768 and 1440 px
pnpm testnet:smoke       # live scans, reported separately
```

Set `TEST_DATABASE_URL` to run the store tests on PostgreSQL. **They empty that database.**

## Limits

- Testnet only. The public RPC server keeps about seven days of events. An older starting point gives INCONCLUSIVE, so the live demo has to be recorded again with `pnpm testnet:demo`. Saved bundles keep working.
- A new address needs two readings. The first one only stores the starting point.
- Supported events are `transfer`, `mint`, `burn` and `clawback`. `approve`, `set_admin` and `set_authorized` are known to have no balance effect. Any other event that names the inspected address gives INCONCLUSIVE. This includes `fee`, so most accounts holding native XLM cannot be reconciled.
- M and W addresses are refused.
- A difference does not prove a vulnerability or a loss. A legitimate share model can cause it.
- Digests show that a bundle is unchanged. They do not show who produced it.
- The fixture tokens are small test contracts without allowances. Do not use them as a token template.

[docs/architecture.md](docs/architecture.md) explains the design and lists where it differs from the PRD.

Licensed under Apache-2.0.
