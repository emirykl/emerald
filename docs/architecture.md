# Architecture

```
address ─► web (Next.js) ─► API (Fastify) ─► PostgreSQL queue ─► worker
                                                               │      │
                                        Stellar RPC or fixtures┘      └► Rust engine
                                                                          │
                              web report · CLI replay · CI ◄── evidence bundle
```

| Path | Role |
| --- | --- |
| `crates/engine` | All accounting rules, XDR decoding, bundles, `emerald` CLI |
| `contracts/observer` | Returns balance, decimals, ledger and network id from one context |
| `contracts/registry` | Optional public record of a report digest |
| `contracts/fixtures` | Demo tokens and the harness that records them |
| `schema` | One JSON Schema. TypeScript types are generated from it and tests validate against it |
| `packages/sdk` | Types, API client, exact number formatting, release comparison check |
| `packages/mcp` | Three read-only MCP tools on top of the API client |
| `services/api` | HTTP API, queue, worker, RPC and fixture adapters |
| `apps/web` | Scan, report and lab screens |
| `fixtures` | Recorded evidence bundles |

## Decisions

**Rules live in one place.** The worker, the CLI and CI run the same binary. TypeScript never decides a result. The worker keeps its own running total, and a run fails if that total differs from the engine's.

**Same ledger.** The observer returns the balance with `ledger.sequence()` and the network id. A reading counts only if that sequence equals the `latestLedger` of the same RPC response. Twelve consecutive Testnet simulations across several ledgers were equal on 22 December 2026. If they ever differ the result is `LEDGER_UNALIGNED`.

**An empty page is not the end.** `getEvents` scans about 10,000 ledgers per request, so a quiet token returns empty pages in the middle of its history. The ledger inside the cursor shows how far the scan got, and the worker continues until it covers L1. Stopping at the first empty page would produce false results.

**Resumable work.** A page, its cursor and the running total are committed together. Workers hold a lease with a random token. After a crash another worker resumes from the cursor, and the old one can no longer write.

**Ownership.** Visitors are anonymous. A random cookie identifies them and the database stores only its hash. A report id alone gives no access. Shared links use a separate revocable token and return a redacted summary.

**Replay does not trust the report.** The manifest carries every input that is not in the data files. The CLI recomputes the report from those and then compares it with the saved one.

**On-chain records never touch a key.** Emerald shows what would become public and prints a command. The publisher runs it with Stellar CLI. The inspected address is not recorded. A record shows that a report is unchanged, not that its data is true.

**MCP answers are redacted.** They go to a model provider, so addresses are shortened and transactions left out unless the caller asks for details. The server has its own anonymous session and cannot read reports made in a browser. Statuses are copied from the engine.

## Security

- Scan input is public. There is no key, wallet or transfer to steal. The assets are availability and the privacy of a visitor's reports.
- A report belongs to an anonymous 256-bit session cookie. Only its hash is stored. A foreign id gives the same 404 as an unknown one.
- Tokens are hostile input. Event size, page count and claimed decimals are limited.
- The web server appends the real peer to `X-Forwarded-For`, so a client cannot choose the address that is rate limited. Set `TRUST_PROXY` to the number of proxies in front of the API.
- Behind HTTPS set `COOKIE_SECURE=true` and a database password of your own, and let the proxy send HSTS.
- Known gap: the content security policy allows inline scripts, which Next.js needs without nonces. No page renders HTML from data.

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
- **P1.** The TypeScript package builds and installs from its tarball, but it is not published to npm. Raven is not integrated.
- **P2.** Mainnet, asset discovery, long-term archive, notifications and the ecosystem panel are not built.
- **Project skills.** The files under `.claude/skills` were written from sections 16–20 to replace the missing kit.
- **Demo video.** It shows real command output instead of a GitHub Actions run, because the workflow has not run yet.
- **Not measured.** Core Web Vitals from real users.
