# Submission

## Summary

Emerald helps Stellar developers test whether a wallet can reconstruct a token balance from its events. It compares the event history with a contract reading at the same ledger and exports a reproducible test case. If the records are incomplete, Emerald explains what is missing before a team makes a listing decision.

## What works today

- Live scans on Stellar Testnet with a same-ledger balance reading from an observer contract
- Three results: match, mismatch and inconclusive with a reason
- Evidence bundles that replay offline with fixed exit codes for CI
- A lab that compares a token release with its corrected version
- Optional on-chain record of a report digest, signed by the publisher
- Read-only MCP tools

## Roadmap

Mainnet, asset discovery, long-term event archive, notifications.

## Before 29 December, 18:00 (Türkiye)

- [ ] 28 December: run `pnpm testnet:demo` and `pnpm testnet:smoke`. The recording of 22 December leaves the RPC history window on 29 December. Update the contract links in `README.md`, then record the video again.
- [ ] Push to a public repository and check that CI passes, including the separate `testnet` job
- [ ] Open the README links in a clean browser and follow the setup on another machine
- [ ] Upload `docs/demo/emerald-demo.mp4`
- [ ] Tag `v1.0.0`
- [ ] Record pilot results in `docs/pilot.md`, or say that there were none
