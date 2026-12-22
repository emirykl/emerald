//! Runs the fixture contracts in the Soroban test host and records what they
//! really emit and store. Fixture bundles are produced here, never by hand.

use emerald_engine::bundle::{pack, Bundle};
use emerald_engine::evaluate::sha256_hex;
use emerald_engine::model::*;
use emerald_engine::normalize::{normalize, Normalized};
use emerald_engine::{RULE_VERSION, SCHEMA_VERSION};
use soroban_sdk::testutils::{Events as _, Ledger as _};
use soroban_sdk::{Address, Env, String as HostString};
use stellar_xdr::{
    ContractEventBody, ContractId, Hash, Limits, PublicKey, ScAddress, Uint256, WriteXdr,
};

mod token {
    soroban_sdk::contractimport!(file = "../../wasm/fixture_silent_accrual.wasm");
}
mod observer {
    soroban_sdk::contractimport!(file = "../../wasm/emerald_observer.wasm");
}

pub const PASSPHRASE: &str = "Emerald Fixture Network ; December 2026";
const BASELINE_LEDGER: u32 = 10_001;

/// `tx` is the position of the transaction in its ledger. Event ids are unique
/// per network, so two tokens must not reuse one.
pub fn raw_events(env: &Env, ledger: u32, tx: u64, tx_hash: &str) -> Vec<RawEvent> {
    env.events()
        .all()
        .events()
        .iter()
        .zip(0u32..)
        .map(|(event, index)| {
            let ContractEventBody::V0(body) = &event.body;
            let xdr = |v: &stellar_xdr::ScVal| v.to_xdr_base64(Limits::none()).unwrap();
            RawEvent {
                // Same layout as Stellar RPC: ledger, transaction, operation 0.
                event_id: format!("{:019}-{index:010}", (u64::from(ledger) << 32) | (tx << 12)),
                ledger,
                tx_hash: tx_hash.into(),
                event_index: index,
                contract_id: event.contract_id.as_ref().unwrap().to_string(),
                successful: true,
                topics_xdr: body.topics.iter().map(xdr).collect(),
                value_xdr: xdr(&body.data),
            }
        })
        .collect()
}

/// Effect on `holder` of the events published by the last contract call.
/// Generated regression tests use this.
pub fn net_effect(env: &Env, token: &Address, holder: &Address) -> i128 {
    let (token, holder) = (
        token.to_string().to_string(),
        holder.to_string().to_string(),
    );
    raw_events(env, 1, 1, "")
        .iter()
        .filter(|event| event.contract_id == token)
        .map(|event| match normalize(event) {
            Normalized::Effect(e) => {
                let received = if e.to.as_ref() == Some(&holder) {
                    e.amount
                } else {
                    0
                };
                let sent = if e.from.as_ref() == Some(&holder) {
                    e.amount
                } else {
                    0
                };
                received - sent
            }
            Normalized::NoBalanceEffect => 0,
            other => panic!("event cannot be interpreted: {other:?}"),
        })
        .sum()
}

struct Spec {
    id: &'static str,
    tx: u64,
    contract: &'static str,
    label: &'static str,
    wasm: &'static [u8],
    share_action: &'static str,
    missing_ledger: Option<u32>,
    expected: Status,
}

const SPECS: [Spec; 4] = [
    Spec {
        id: "standard",
        tx: 1,
        contract: "standard",
        label: "Emerald Standard",
        wasm: include_bytes!("../../../wasm/fixture_standard.wasm"),
        share_action: "mint",
        missing_ledger: None,
        expected: Status::Match,
    },
    Spec {
        id: "silent-accrual",
        tx: 2,
        contract: "silent_accrual",
        label: "Emerald LP",
        wasm: include_bytes!("../../../wasm/fixture_silent_accrual.wasm"),
        share_action: "accrue",
        missing_ledger: None,
        expected: Status::Mismatch,
    },
    Spec {
        id: "compliant-accrual",
        tx: 3,
        contract: "compliant_accrual",
        label: "Emerald LP v2",
        wasm: include_bytes!("../../../wasm/fixture_compliant_accrual.wasm"),
        share_action: "accrue",
        missing_ledger: None,
        expected: Status::Match,
    },
    Spec {
        id: "missing-history",
        tx: 4,
        contract: "compliant_accrual",
        label: "Emerald LP v2",
        wasm: include_bytes!("../../../wasm/fixture_compliant_accrual.wasm"),
        share_action: "accrue",
        missing_ledger: Some(10_003),
        expected: Status::Inconclusive,
    },
];

fn seeded(seed: &str) -> [u8; 32] {
    let hex = sha256_hex(format!("emerald-fixture:{seed}").as_bytes());
    std::array::from_fn(|i| u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).unwrap())
}

fn account(env: &Env, seed: &str) -> Address {
    let key = PublicKey::PublicKeyTypeEd25519(Uint256(seeded(seed)));
    Address::from_str(env, &key.to_string())
}

fn contract(env: &Env, seed: &str) -> Address {
    let id = ScAddress::Contract(ContractId(Hash(seeded(seed))));
    Address::from_str(env, &id.to_string())
}

fn hash(seed: &str) -> String {
    sha256_hex(format!("emerald-fixture:{seed}").as_bytes())
}

fn generate(spec: &Spec) -> Bundle {
    let env = Env::default();
    env.mock_all_auths();
    let network_id = sha256_hex(PASSPHRASE.as_bytes());
    env.ledger().with_mut(|ledger| {
        ledger.network_id =
            std::array::from_fn(|i| u8::from_str_radix(&network_id[i * 2..i * 2 + 2], 16).unwrap());
        ledger.sequence_number = BASELINE_LEDGER;
    });

    let admin = account(&env, "admin");
    let holder = account(&env, "holder");
    let peer = account(&env, "peer");
    let id = contract(&env, spec.id);
    let args = (
        admin,
        HostString::from_str(&env, spec.label),
        HostString::from_str(&env, "EMLP"),
    );
    env.register_at(&id, spec.wasm, args);
    let observer_id = contract(&env, "observer");
    env.register_at(&observer_id, observer::WASM, ());
    let token = token::Client::new(&env, &id);
    let witness = observer::Client::new(&env, &observer_id);

    let token_id = id.to_string().to_string();
    let holder_id = holder.to_string().to_string();
    let code_hash = sha256_hex(spec.wasm);
    let observe = |env: &Env| {
        let seen = witness.observe(&id, &holder);
        assert_eq!(seen.ledger, env.ledger().sequence());
        Observation {
            ledger: seen.ledger,
            ledger_hash: Some(hash(&format!("ledger:{}", seen.ledger))),
            network_id: network_id.clone(),
            token_id: token_id.clone(),
            holder: holder_id.clone(),
            balance_raw: seen.balance.to_string(),
            decimals: seen.decimals,
            observed_at: format!("2026-12-22T09:00:{:02}Z", (seen.ledger - 10_000) * 5),
            source: "fixture".into(),
            code_hash: Some(code_hash.clone()),
        }
    };

    let tx = |ledger: u32| hash(&format!("{}:tx:{ledger}", spec.id));
    let mut events = Vec::new();
    token.mint(&holder, &1_000);
    events.extend(raw_events(
        &env,
        BASELINE_LEDGER,
        spec.tx,
        &tx(BASELINE_LEDGER),
    ));
    let baseline = observe(&env);

    let actions: Vec<ScenarioAction> = [
        (10_002, "transfer_out", 200),
        (10_003, spec.share_action, 150),
        (10_004, "transfer_out", 100),
    ]
    .into_iter()
    .map(|(ledger, action, amount)| ScenarioAction {
        ledger,
        action: action.into(),
        amount_raw: i128::to_string(&amount),
    })
    .collect();

    let mut checkpoints = Vec::new();
    for step in &actions {
        env.ledger().set_sequence_number(step.ledger);
        let amount = parse_raw(&step.amount_raw).unwrap();
        match step.action.as_str() {
            "transfer_out" => token.transfer(&holder, &peer, &amount),
            "mint" => token.mint(&holder, &amount),
            "accrue" => token.accrue(&holder, &amount),
            other => unreachable!("{other}"),
        }
        events.extend(raw_events(&env, step.ledger, spec.tx, &tx(step.ledger)));
        checkpoints.push(observe(&env));
    }
    let observation = checkpoints.pop();
    events.retain(|event| Some(event.ledger) != spec.missing_ledger);

    // Ledger numbers are left out: the same inputs land on other ledgers on a
    // live network. `testnet-demo.ts` computes the same digest.
    let inputs: Vec<_> = actions.iter().map(|a| (&a.action, &a.amount_raw)).collect();
    let inputs_digest = sha256_hex(&serde_json::to_vec(&(&baseline.balance_raw, &inputs)).unwrap());
    pack(&EvaluationInput {
        schema_version: SCHEMA_VERSION.into(),
        rule_version: RULE_VERSION.into(),
        report_id: format!("sample-{}", spec.id),
        created_at: "2026-12-22T09:01:00Z".into(),
        network: Network {
            id: network_id,
            passphrase: PASSPHRASE.into(),
        },
        token_id,
        token_label: Some(spec.label.into()),
        holder: holder_id,
        source: Source {
            kind: "fixture".into(),
            id: "soroban-test-host".into(),
        },
        baseline: Some(baseline),
        checkpoints,
        observation,
        coverage: Coverage {
            from_ledger: BASELINE_LEDGER,
            to_ledger: 10_004,
            source_oldest_ledger: Some(10_000),
            source_latest_ledger: Some(10_004),
            complete: spec.missing_ledger.is_none(),
            gaps: spec
                .missing_ledger
                .map(|l| LedgerRange { from: l, to: l })
                .into_iter()
                .collect(),
            read_errors: spec
                .missing_ledger
                .map(|l| ReadError {
                    code: "PAGE_MISSING".into(),
                    detail: format!("no event page covers ledger {l}"),
                })
                .into_iter()
                .collect(),
        },
        events,
        scenario: Some(Scenario {
            id: spec.id.into(),
            contract: spec.contract.into(),
            synthetic: true,
            inputs_digest,
            expected_status: spec.expected,
            actions,
        }),
    })
    .unwrap()
}

pub fn all() -> Vec<(&'static str, Bundle)> {
    SPECS.iter().map(|spec| (spec.id, generate(spec))).collect()
}
