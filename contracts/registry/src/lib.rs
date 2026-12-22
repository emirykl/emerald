#![no_std]
//! Optional public record of a report digest, signed by its publisher.
//!
//! A record shows that a report has not changed since it was recorded. It does
//! not show that the data behind the report is true. The inspected holder is
//! never part of a record.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env,
    String,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Entry {
    pub code_hash: BytesN<32>,
    pub network_id: BytesN<32>,
    pub rule_version: String,
    pub token: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub entry: Entry,
    pub recorded_at: u64,
}

#[contracttype]
enum Key {
    Record(Address, BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyRecorded = 1,
}

#[contractevent(topics = ["recorded"], data_format = "single-value")]
struct Recorded {
    #[topic]
    publisher: Address,
    digest: BytesN<32>,
}

#[contract]
pub struct Registry;

#[contractimpl]
impl Registry {
    /// Records are final: the same publisher cannot replace one.
    pub fn record(
        env: Env,
        publisher: Address,
        digest: BytesN<32>,
        entry: Entry,
    ) -> Result<(), Error> {
        publisher.require_auth();
        let key = Key::Record(publisher.clone(), digest.clone());
        let store = env.storage().persistent();
        if store.has(&key) {
            return Err(Error::AlreadyRecorded);
        }
        let recorded_at = env.ledger().timestamp();
        store.set(&key, &Record { entry, recorded_at });
        Recorded { publisher, digest }.publish(&env);
        Ok(())
    }

    pub fn get(env: Env, publisher: Address, digest: BytesN<32>) -> Option<Record> {
        env.storage()
            .persistent()
            .get(&Key::Record(publisher, digest))
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger as _};

    fn setup(env: &Env) -> (RegistryClient<'_>, Address, BytesN<32>, Entry) {
        let client = RegistryClient::new(env, &env.register(Registry, ()));
        let entry = Entry {
            code_hash: BytesN::from_array(env, &[1; 32]),
            network_id: BytesN::from_array(env, &[2; 32]),
            rule_version: String::from_str(env, "1.0"),
            token: Address::generate(env),
        };
        let digest = BytesN::from_array(env, &[3; 32]);
        (client, Address::generate(env), digest, entry)
    }

    #[test]
    fn records_once_per_publisher() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000);
        let (client, publisher, digest, entry) = setup(&env);
        client.record(&publisher, &digest, &entry);
        assert_eq!(env.auths()[0].0, publisher);

        env.ledger().set_timestamp(2_000);
        let again = client.try_record(&publisher, &digest, &entry);
        assert_eq!(again, Err(Ok(Error::AlreadyRecorded)));
        let saved = client.get(&publisher, &digest).unwrap();
        assert_eq!((saved.recorded_at, saved.entry), (1_000, entry.clone()));

        // Someone else's record is separate and does not block this one.
        let other = Address::generate(&env);
        assert_eq!(client.get(&other, &digest), None);
        client.record(&other, &digest, &entry);
    }

    #[test]
    #[should_panic(expected = "Unauthorized")]
    fn needs_the_publisher_signature() {
        let env = Env::default();
        let (client, publisher, digest, entry) = setup(&env);
        client.record(&publisher, &digest, &entry);
    }
}
