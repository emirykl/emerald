# Emerald

Compares an event-derived Stellar token balance with the contract's own reading at the same ledger. Read `docs/architecture.md` before changing behaviour. The PRD is `Emerald.md`.

## Rules

- Only `crates/engine` decides a status. TypeScript passes it through. Never derive a status from a colour, a chart or generated text.
- Amounts are i128. Use checked arithmetic in Rust, `BigInt` in TypeScript and decimal strings in JSON.
- Unknown is not zero. When evidence is missing the result is INCONCLUSIVE with a reason code.
- Technical failures are never balance results.
- Never log a full address, put one in a URL or accept a secret key.
- Say "150 shares difference", not "150 shares lost".
- A change that affects results needs a new `RULE_VERSION`.
- A visual change does not touch accounting code.

## After a change

- Schema: edit `schema/emerald.schema.json`, mirror it in `crates/engine/src/model.rs`, then run `pnpm schema`.
- Fixture contracts: `stellar contract build --out-dir contracts/wasm` with CLI 30, `cargo run -p fixture-harness --bin gen-fixtures`, then record Testnet again.
- UI text: English only, in `apps/web/lib/messages.ts`. Keep it short and leave out explanations the screen already gives.

## Checks

`cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build && pnpm e2e`. Report `pnpm testnet:smoke` separately.
