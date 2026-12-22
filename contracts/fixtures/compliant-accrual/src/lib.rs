#![no_std]
//! The corrected release: `accrue` adds shares and publishes `mint`.

use soroban_sdk::{contract, contractimpl, Address, Env, MuxedAddress, String};

#[contract]
pub struct CompliantAccrualToken;

#[contractimpl]
impl CompliantAccrualToken {
    pub fn __constructor(env: Env, admin: Address, name: String, symbol: String) {
        fixture_core::init(&env, &admin, &name, &symbol);
    }

    pub fn name(env: Env) -> String {
        fixture_core::name(&env)
    }

    pub fn symbol(env: Env) -> String {
        fixture_core::symbol(&env)
    }

    pub fn decimals(_env: Env) -> u32 {
        0
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        fixture_core::balance(&env, &id)
    }

    pub fn mint(env: Env, to: Address, amount: i128) {
        fixture_core::mint(&env, to, amount);
    }

    pub fn transfer(env: Env, from: Address, to: MuxedAddress, amount: i128) {
        fixture_core::transfer(&env, from, to, amount);
    }

    pub fn burn(env: Env, from: Address, amount: i128) {
        fixture_core::burn(&env, from, amount);
    }

    pub fn accrue(env: Env, holder: Address, amount: i128) {
        fixture_core::mint(&env, holder, amount);
    }
}
