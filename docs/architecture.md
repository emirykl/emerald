# Architecture

How Emerald reaches a result, what it stores and where its limits are. The [README](../README.md) explains how to run it.

[Components](#components) · [Life of a scan](#life-of-a-scan) · [The engine](#the-engine) · [Reading Stellar](#reading-stellar) · [Queue and storage](#queue-and-storage) · [Evidence bundles](#evidence-bundles) · [Contracts](#contracts) · [Security](#security) · [Hosting](#hosting) · [Measurements](#measurements) · [Differences from the PRD](#differences-from-the-prd)

## Components

| Path | Role |
| --- | --- |
| `crates/engine` | All accounting rules, XDR decoding, bundles, `emerald` CLI |
| `contracts/observer` | Returns balance, decimals, ledger and network id from one context |
| `contracts/registry` | Optional public record of a report digest |
| `contracts/fixtures` | Demo tokens and the harness that records them |
| `schema` | One JSON Schema. TypeScript types are generated from it and tests validate against it |
| `packages/sdk` | `emerald-sdk`: types, API client, exact number formatting, release comparison check |
| `packages/mcp` | Three read-only MCP tools on top of the API client |
| `services/api` | HTTP API, queue, worker, RPC and fixture adapters |
| `apps/web` | Scan, report and lab screens |
| `fixtures` | Recorded evidence bundles |

The worker, the CLI and CI run the same engine binary, so the rules live in one place. TypeScript passes a status through and never derives one.

## Life of a scan

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant D as PostgreSQL
  participant W as Worker
  participant R as Stellar RPC
  participant E as Rust engine
  C->>A: POST /v1/scans
  A->>D: store run (queued)
  A-->>C: 202 runId
  W->>D: claim run, take lease
  W->>R: check network and baseline ledger hash
  W->>R: simulate observer, giving B1 at L1
  loop until the cursor covers L1
    W->>R: getEvents after L0
    W->>E: normalize
    W->>D: commit page, cursor and running total
  end
  W->>E: evaluate
  E-->>W: report and bundle files
  W->>D: store report (complete)
  C->>A: GET /v1/scans/{id}, then the report
```

L1 is fixed before events are read, so the end of the range cannot move during a scan.

A run is `queued`, `running`, `complete`, `failed` or `cancelled`. That is separate from the result: only a `complete` run has a report, and a failed run has an error code instead of a status.

## The engine

The engine is a pure function from an evaluation input to a report. It has no clock, no network and no randomness. The worker passes the report id and the time in.

`evaluate` works in this order:

1. **Versions.** Another schema major version or another rule version is refused with a technical error.
2. **Preconditions.** Each missing piece of evidence adds a reason code: no baseline, no reading, another network, ledgers that do not line up, a source behind L1, or a gap in the history.
3. **Select events.** Only successful events of this contract in `(L0, L1]` count. An exact duplicate id is counted once. The same id with different content, or events out of order, is a technical error.
4. **Apply events.** Each event is decoded from raw XDR and applied with checked i128 arithmetic. Overflow is a technical error, not a result.
5. **Compare.** Only when no reason code was added. A zero difference is MATCH, anything else is MISMATCH with `DELTA_NONZERO`.
6. **Locate.** Readings between L0 and L1 narrow down where the balances first differ. `exact` is true only when the last equal and the first different reading are on consecutive ledgers.

### Events

| Event | Effect on the inspected address |
| --- | --- |
| `transfer` | Adds for the receiver, subtracts for the sender, zero when both are the same |
| `mint` | Adds |
| `burn`, `clawback` | Subtracts |
| `approve`, `set_admin`, `set_authorized` | None |
| Any other event that names the address | `FORMAT_UNKNOWN` |
| Any other event that does not | Counted, no effect |
| A known event that cannot be read | `FORMAT_UNKNOWN`, because its parties are unknown |

An amount is a plain i128 or a map with an `amount` field. A muxed id is stored, and the amount goes to the base address once. Older asset contract events put the admin before the affected party in `mint` and `clawback`. Both layouts are read.

After an event that cannot be interpreted, or a gap, the report states no running balance. The chart leaves a hole there.

## Reading Stellar

**Same ledger.** The observer returns the balance with `ledger.sequence()` and the network id. A reading counts only if that sequence equals the `latestLedger` of the same RPC response. Twelve consecutive Testnet simulations across several ledgers were equal on 22 December 2026. If they ever differ the result is `LEDGER_UNALIGNED`.

**An empty page is not the end.** `getEvents` scans about 10,000 ledgers per request, so a quiet token returns empty pages in the middle of its history. The ledger inside the cursor shows how far the scan got, and the worker continues until it covers L1. Stopping at the first empty page would produce false results.

**A cursor can stop inside a ledger.** A cursor that points at an event does not close its ledger, because more events of that ledger may follow. Coverage then ends one ledger earlier.

**A stuck source.** A cursor that repeats while the source is already past L1 ends the scan as incomplete. If the source is behind L1, the worker waits up to 30 seconds.

**Network resets.** A stored baseline keeps its ledger hash. If the same ledger now has another hash, the baseline is invalidated.

**Retries.** An RPC call is tried three times with growing, randomized delays and respects `Retry-After`. A JSON-RPC error is an answer and is not repeated.

## Queue and storage

PostgreSQL holds both the queue and the evidence. Without `DATABASE_URL` the API uses an in-process PostgreSQL (PGlite) that is empty on every start.

| Table | Content |
| --- | --- |
| `runs` | One scan: request, status, cursor, running total and lease |
| `snapshots` | Contract readings, unique per network, token, holder, ledger and source |
| `events` | Raw XDR and decoded fields, unique per network and event id |
| `run_events` | Which run used which event |
| `reports` | The result and the four bundle files |

Amounts are `NUMERIC(39,0)` limited to the i128 range. Muxed ids are limited to u64.

**Resumable work.** A page, its cursor and the running total are committed together. Workers hold a 60-second lease with a random token and renew it every second. After a crash another worker resumes from the cursor, and the old one can no longer write.

**Two totals.** The running total is kept by the worker, apart from the engine's own sum. A run fails with `TOTAL_MISMATCH` if they differ.

**Idempotency.** The same key and body return the same run. The same key with another body gives 409. An identical scan that is still open is returned instead of a second one.

**Retention.** Runs and reports are deleted after 24 hours. Events and readings go once nothing refers to them.

## Evidence bundles

`report.json`, `observations.json` and `events.ndjson` hold the result and its evidence. `manifest.json` holds every other input and the SHA-256 of those three files.

A replay checks the versions and the file list, then the digests. It recomputes the report from the manifest and the two evidence files, and compares the result with the saved one field by field. The saved report is never an input. Files over 10 MB are refused, and file names in a manifest are never used as paths.

| Change to a bundle | Outcome |
| --- | --- |
| A file is edited | `BUNDLE_MODIFIED`, exit 3 |
| The report is edited and its digest updated | `REPORT_MISMATCH`, exit 3 |
| Evidence and report are both rebuilt | Accepted. Digests do not show who produced a bundle |

## Contracts

**Observer.** One function, `observe(token, holder)`. It has no storage, no authorization and no events, and it is simulated, never submitted.

**Registry.** `record(publisher, digest, entry)` needs the publisher's signature and cannot be overwritten. Emerald never touches a key: it shows what would become public and prints a command that the publisher runs with Stellar CLI. The inspected address is not recorded. A record shows that a report is unchanged, not that its data is true.

**Fixtures.** Three tokens share one core and differ only in how they accrue. The harness runs the same actions on each. A test checks that the committed bundles equal a fresh run.

## Reports, sharing and MCP

Visitors are anonymous. A random cookie identifies them and the database stores only its hash. A report id alone gives no access. Shared links use a separate revocable token and return a redacted summary.

MCP answers go to a model provider, so holder addresses are shortened and transactions left out unless the caller asks for details. The server has its own anonymous session and cannot read reports made in a browser. Statuses are copied from the engine.

## Security

- Scan input is public. There is no key, wallet or transfer to steal. The assets are availability and the privacy of a visitor's reports.
- A report belongs to an anonymous 256-bit session cookie. Only its hash is stored. A foreign id gives the same 404 as an unknown one.
- Tokens are hostile input. Event size, page count and claimed decimals are limited.
- The web server appends the real peer to `X-Forwarded-For`, so a client cannot choose the address that is rate limited. Set `TRUST_PROXY` to the number of proxies in front of the API.
- Behind HTTPS set `COOKIE_SECURE=true` and a database password of your own, and let the proxy send HSTS.
- The content security policy of a page allows only scripts with the nonce of that response (`apps/web/proxy.ts`). Inline style attributes stay allowed, because components and the motion library set them. No page renders HTML from data.

## Hosting

[emerald-protocol.vercel.app](https://emerald-protocol.vercel.app) runs both parts in one Vercel project (`vercel.json`). The API is the last stage of the `Dockerfile` and has no public route. Only the web app reaches it, through a service binding.

- Settings: `APP_MODE=testnet`, `PORT=4000`, `COOKIE_SECURE=true`, `CLIENT_IP_HEADER=x-emerald-client`.
- The binding hides the visitor's address, so the web app names it in that header. Without it all visitors would share one rate limit.
- `DATABASE_URL` points to a Neon PostgreSQL database. It is required here: Vercel starts more than one API container under load, and an in-process database would give each its own runs and reports.
- A container that stops during a scan loses nothing. Another one resumes from the last stored page.

## Measurements

Taken on 22 December 2026 on one Apple silicon laptop. These are lab values, not field data.

| Page | LCP | CLS | Slowest interaction | Transfer |
| --- | --- | --- | --- | --- |
| `/scan` | 524 ms | 0 | 56 ms | 246 KB |
| `/reports/sample-silent-accrual` | 528 ms | 0 | 72 ms | 261 KB |
| `/lab` | 516 ms | 0 | 16 ms | 264 KB |

75th percentile of five loads at 390 px, 4x CPU slowdown, 1.6 Mbps and 150 ms latency (`apps/web/scripts/vitals.mjs`).

| Scan | Runs | P95 |
| --- | --- | --- |
| Recorded data | 40 | 0.04 s |
| Live Testnet | 20 | 1.96 s |

`pnpm --filter @emerald/api scan-times`. The live scans covered a few hundred ledgers. Longer ranges need more pages.

## Differences from the PRD

- **Look.** The owner replaced the white theme and the flat SVG stone of sections 7 and 17 with a dark emerald page and a moving 3D stone. The page background is the same stone stretched to the window: its rim frames the content and its table stays dark behind text. `apps/web/lib/stone.ts` traces rays through the facet planes in WebGL. It draws at most 30 frames a second, lowers its resolution on slow devices, pauses in hidden tabs and shows one still frame with reduced motion. Without hardware WebGL the page shows a still image. Amounts stay on dark, nearly opaque panels.

- **Language.** The owner chose a site in English only, with minimal text. The PRD asks for Turkish and English. The SDK can still format amounts the Turkish way.

- **Design references.** `Emerald.html` and `EmeraldKit.zip` were not available. The interface follows the pictures in the PDF and sections 7 and 16–20.
- **SDK versions.** The PRD names Rust SDK 30.0.0 and JS SDK 17.4.0. The project pins 30.1.0 and 17.5.0. Contracts are built with Stellar CLI 30.0.1.
- **Phone details.** Section 7 opens details below the row, sections 6 and 18 from the bottom. The later description was followed.
- **Index colour.** Section 7 reserves orange for differences, but the PDF chart draws the index line in orange. The chart follows the picture.
- **Extra reason codes.** `BALANCE_UNREADABLE` was added. `NETWORK_MISMATCH` is refused before a job starts, and the engine also reports it as INCONCLUSIVE, because sections 9 and 23 differ.
- **Release comparison** is part of the lab, as sections 6 and 14 ask, although section 3 lists it under P1.
- **External wallet backend** balances are not shown.
- **P1.** The TypeScript package is named `emerald-sdk`. Raven is not integrated.
- **Demo video.** A 38 second introduction replaces the 90 second demo of section 15. The rules make a video optional.
- **P2.** Mainnet, asset discovery, long-term archive, notifications and the ecosystem panel are not built.
- **Project skills.** The files under `.claude/skills` were written from sections 16–20 to replace the missing kit.
- **Not measured.** Core Web Vitals from real users.
