# Submission

## Summary

Emerald helps Stellar developers test whether a wallet can reconstruct a token balance from its events. It compares the event history with a contract reading at the same ledger and exports a reproducible test case. If the records are incomplete, Emerald explains what is missing before a team makes a listing decision.

## What works today

- A live app on Testnet, no installation needed: https://emerald-protocol.vercel.app
- Live scans on Stellar Testnet with a same-ledger balance reading from an observer contract
- Three results: match, mismatch and inconclusive with a reason
- Evidence bundles that replay offline with fixed exit codes for CI
- A lab that compares a token release with its corrected version
- Optional on-chain record of a report digest, signed by the publisher
- `emerald-sdk`, a typed TypeScript client, published on npm
- Read-only MCP tools

## Roadmap

Mainnet, asset discovery, long-term event archive, notifications.

## Before 29 December, 18:00 (Türkiye)

- [x] Push to a public repository and check that CI passes, including the separate `testnet` job
- [x] Install from a clean clone, with and without Docker (`docs/pilot.md`)
- [x] Check the README links
- [x] Say in `docs/pilot.md` that there was no outside trial
- [x] Publish [`emerald-sdk`](https://www.npmjs.com/package/emerald-sdk) to npm
- [x] 27 December: run `pnpm testnet:demo` and `pnpm testnet:smoke` and update the contract links in `README.md`. This recording leaves the RPC history window on 3 January

Introduction video: https://youtu.be/gkiUSNQNz24. The rules make a video optional.
