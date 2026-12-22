#![no_std]
//! Accounting shared by the Emerald fixture tokens.
//!
//! These are deliberately small test tokens, not production assets: they have
//! no allowances. Every contract built on this crate moves balances the same
//! way. They differ only in whether `accrue` publishes a `mint` event.

use soroban_sdk::{
    contracterror, contractevent, contracttype, panic_with_error, Address, Env, MuxedAddress,
    String,
};

#[contracttype]
enum Key {
    Admin,
    Name,
    Symbol,
    Balance(Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum TokenError {
    NegativeAmount = 1,
    InsufficientBalance = 2,
    Overflow = 3,
}

#[contractevent(topics = ["mint"], data_format = "single-value")]
struct Mint {
    #[topic]
    to: Address,
    amount: i128,
}

#[contractevent(topics = ["burn"], data_format = "single-value")]
struct Burn {
    #[topic]
    from: Address,
    amount: i128,
}

#[contractevent(topics = ["transfer"], data_format = "single-value")]
struct Transfer {
    #[topic]
    from: Address,
    #[topic]
    to: Address,
    amount: i128,
}

/// CAP-67 shape used when the recipient carries a muxed id.
#[contractevent(topics = ["transfer"])]
struct TransferMuxed {
    #[topic]
    from: Address,
    #[topic]
    to: Address,
    to_muxed_id: u64,
    amount: i128,
}

pub fn init(env: &Env, admin: &Address, name: &String, symbol: &String) {
    let store = env.storage().instance();
    store.set(&Key::Admin, admin);
    store.set(&Key::Name, name);
    store.set(&Key::Symbol, symbol);
}

pub fn name(env: &Env) -> String {
    env.storage().instance().get(&Key::Name).unwrap()
}

pub fn symbol(env: &Env) -> String {
    env.storage().instance().get(&Key::Symbol).unwrap()
}

pub fn balance(env: &Env, holder: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&Key::Balance(holder.clone()))
        .unwrap_or(0)
}

fn require_admin(env: &Env) {
    let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
    admin.require_auth();
}

fn check_amount(env: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(env, TokenError::NegativeAmount);
    }
}

fn write(env: &Env, holder: &Address, value: i128) {
    // No TTL extension: fixture state only has to outlive the RPC history window.
    env.storage()
        .persistent()
        .set(&Key::Balance(holder.clone()), &value);
}

fn credit(env: &Env, holder: &Address, amount: i128) {
    let next = balance(env, holder)
        .checked_add(amount)
        .unwrap_or_else(|| panic_with_error!(env, TokenError::Overflow));
    write(env, holder, next);
}

fn debit(env: &Env, holder: &Address, amount: i128) {
    let current = balance(env, holder);
    if current < amount {
        panic_with_error!(env, TokenError::InsufficientBalance);
    }
    write(env, holder, current - amount);
}

pub fn mint(env: &Env, to: Address, amount: i128) {
    require_admin(env);
    check_amount(env, amount);
    credit(env, &to, amount);
    Mint { to, amount }.publish(env);
}

pub fn burn(env: &Env, from: Address, amount: i128) {
    from.require_auth();
    check_amount(env, amount);
    debit(env, &from, amount);
    Burn { from, amount }.publish(env);
}

pub fn transfer(env: &Env, from: Address, to: MuxedAddress, amount: i128) {
    from.require_auth();
    check_amount(env, amount);
    let recipient = to.address();
    debit(env, &from, amount);
    credit(env, &recipient, amount);
    match to.id() {
        Some(to_muxed_id) => TransferMuxed {
            from,
            to: recipient,
            to_muxed_id,
            amount,
        }
        .publish(env),
        None => Transfer {
            from,
            to: recipient,
            amount,
        }
        .publish(env),
    }
}

/// Adds shares without publishing an event. This is the behaviour under test.
pub fn accrue_silently(env: &Env, holder: Address, amount: i128) {
    require_admin(env);
    check_amount(env, amount);
    credit(env, &holder, amount);
}
