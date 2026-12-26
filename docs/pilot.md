# Pilot

Goal: two outside trials, one repeated use and one documented product decision. **No trial has taken place yet.** Do not publish a team's name or logo without permission.

## Our own clean installs

On 26 December 2026 we followed the README from two fresh clones on one Apple silicon laptop. This was done by the project itself and does not count as an outside trial.

| Check | Docker | Without Docker |
| --- | --- | --- |
| Clone to running app | 161 s, with some layers cached | 25 s for install and engine, with cached packages, then the web build |
| Recorded sample | MISMATCH +150 | MISMATCH +150 |
| Live Testnet scan of the compliant token | MATCH | MATCH |
| New address, two readings | INCONCLUSIVE, then MATCH | INCONCLUSIVE, then MATCH |
| Muxed address and secret key | Refused | Refused |
| `emerald-sdk` installed from its tarball | Works | Works |
| Browser tests | Not run | 52 passed, 2 skipped |

The first Docker build failed because the local router answered for crates.io with its own certificate. The second attempt passed without a change.

## Invitation

> Subject: 20 minutes to test your token's events against its balances
>
> Hi [name],
>
> We built Emerald, a read-only tool that checks whether a wallet can rebuild a Stellar token balance from its events. It compares the event history with the contract's own balance at the same ledger and exports a test case you can replay offline.
>
> Would you run it on one of your Testnet tokens? You need Docker and a public address. We never ask for a key. We would like to know how you check this today, how long your first report took, and whether the result changed anything for you.
>
> [repository link]
>
> [your name]

## Record for each trial

| Question | Answer |
| --- | --- |
| Role (token developer, index or wallet developer) | |
| How did you check this before? | |
| Minutes from clone to first report | |
| Text or step that was unclear | |
| Result and reason codes | |
| Decision made because of the report | |
| Used again later? | |
| May we name you? (yes or no, in writing) | |
