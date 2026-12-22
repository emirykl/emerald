#![no_std]
//! Read-only witness. One invocation returns a token balance together with the
//! ledger sequence and network id of the same execution context, so the pair
//! cannot come from two different states.
//!
//! The contract has no constructor, no storage, no authorization and emits
//! nothing. It is meant to be simulated, never submitted.

use soroban_sdk::{contract, contractimpl, contracttype, token, Address, BytesN, Env};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Observation {
    pub balance: i128,
    pub decimals: u32,
    pub ledger: u32,
    pub network_id: BytesN<32>,
}

#[contract]
pub struct Observer;

#[contractimpl]
impl Observer {
    pub fn observe(env: Env, token: Address, holder: Address) -> Observation {
        let client = token::TokenClient::new(&env, &token);
        Observation {
            balance: client.balance(&holder),
            decimals: client.decimals(),
            ledger: env.ledger().sequence(),
            network_id: env.ledger().network_id(),
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events as _, Ledger as _};

    #[test]
    fn returns_balance_and_ledger_from_one_context() {
        let env = Env::default();
        env.mock_all_auths();
        let issuer = Address::generate(&env);
        let holder = Address::generate(&env);
        let sac = env.register_stellar_asset_contract_v2(issuer);
        token::StellarAssetClient::new(&env, &sac.address()).mint(&holder, &1_000);
        env.ledger().set_sequence_number(10_001);

        let observer = ObserverClient::new(&env, &env.register(Observer, ()));
        let seen = observer.observe(&sac.address(), &holder);

        assert_eq!(seen.balance, 1_000);
        assert_eq!(seen.decimals, 7);
        assert_eq!(seen.ledger, 10_001);
        assert_eq!(seen.network_id, env.ledger().network_id());
        assert!(env.events().all().events().is_empty());
        assert!(env.auths().is_empty());
    }
}
