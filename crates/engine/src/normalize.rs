//! Turns raw XDR events into balance effects.

use crate::model::{Kind, RawEvent};
use serde::Serialize;
use stellar_xdr::{Limits, ReadXdr, ScAddress, ScMap, ScVal};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Effect {
    pub kind: Kind,
    pub from: Option<String>,
    pub to: Option<String>,
    pub muxed_id: Option<u64>,
    pub amount: i128,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Normalized {
    Effect(Effect),
    /// Known token event that never changes a balance.
    NoBalanceEffect,
    /// Unknown event type. `addresses` lists every address it mentions so the
    /// caller can tell whether it might concern the inspected holder.
    Unrecognized {
        addresses: Vec<String>,
    },
    /// A known type whose payload could not be read, or undecodable XDR.
    Malformed {
        detail: String,
    },
}

/// Per-event record handed to the API worker for storage.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedRecord {
    pub event_id: String,
    pub kind: String,
    pub from: Option<String>,
    pub to: Option<String>,
    pub amount_raw: Option<String>,
    pub muxed_id: Option<String>,
}

pub fn record(event: &RawEvent) -> NormalizedRecord {
    let (kind, effect) = match normalize(event) {
        Normalized::Effect(e) => (
            match e.kind {
                Kind::Transfer => "transfer",
                Kind::Mint => "mint",
                Kind::Burn => "burn",
                Kind::Clawback => "clawback",
            },
            Some(e),
        ),
        Normalized::NoBalanceEffect => ("no_effect", None),
        Normalized::Unrecognized { .. } => ("unrecognized", None),
        Normalized::Malformed { .. } => ("malformed", None),
    };
    NormalizedRecord {
        event_id: event.event_id.clone(),
        kind: kind.into(),
        amount_raw: effect.as_ref().map(|e| e.amount.to_string()),
        muxed_id: effect
            .as_ref()
            .and_then(|e| e.muxed_id.map(|id| id.to_string())),
        from: effect.as_ref().and_then(|e| e.from.clone()),
        to: effect.and_then(|e| e.to),
    }
}

fn malformed(detail: impl Into<String>) -> Normalized {
    Normalized::Malformed {
        detail: detail.into(),
    }
}

fn decode(xdr: &str) -> Result<ScVal, String> {
    let limits = Limits {
        depth: 64,
        len: 256 * 1024,
    };
    ScVal::from_xdr_base64(xdr, limits).map_err(|e| format!("invalid XDR: {e}"))
}

pub fn normalize(event: &RawEvent) -> Normalized {
    let mut topics = Vec::with_capacity(event.topics_xdr.len());
    for topic in &event.topics_xdr {
        match decode(topic) {
            Ok(value) => topics.push(value),
            Err(detail) => return malformed(detail),
        }
    }
    let value = match decode(&event.value_xdr) {
        Ok(value) => value,
        Err(detail) => return malformed(detail),
    };

    let name = match topics.first() {
        Some(ScVal::Symbol(symbol)) => symbol.to_utf8_string_lossy(),
        _ => String::new(),
    };
    let kind = match name.as_str() {
        "transfer" => Kind::Transfer,
        "mint" => Kind::Mint,
        "burn" => Kind::Burn,
        "clawback" => Kind::Clawback,
        "approve" | "set_admin" | "set_authorized" => return Normalized::NoBalanceEffect,
        _ => {
            let mut addresses = Vec::new();
            topics
                .iter()
                .chain([&value])
                .for_each(|v| collect_addresses(v, &mut addresses));
            return Normalized::Unrecognized { addresses };
        }
    };

    let parties: Vec<Party> = topics[1..]
        .iter()
        .map_while(|t| match t {
            ScVal::Address(a) => Some(Party::from(a)),
            _ => None,
        })
        .collect();
    let (amount, value_muxed_id) = match read_amount(&value) {
        Ok(read) => read,
        Err(detail) => return malformed(format!("{name}: {detail}")),
    };
    if amount < 0 {
        return malformed(format!("{name}: negative amount"));
    }

    // Before CAP-67 the asset contract put the admin ahead of the affected
    // party in mint and clawback, so the affected party is the last address.
    let (from, to) = match (kind, parties.as_slice()) {
        (Kind::Transfer, [from, to]) => (Some(from), Some(to)),
        (Kind::Mint, [to]) | (Kind::Mint, [_, to]) => (None, Some(to)),
        (Kind::Burn, [from]) => (Some(from), None),
        (Kind::Clawback, [from]) | (Kind::Clawback, [_, from]) => (Some(from), None),
        _ => return malformed(format!("{name}: unexpected topics")),
    };
    Normalized::Effect(Effect {
        kind,
        from: from.map(|p| p.base.clone()),
        to: to.map(|p| p.base.clone()),
        muxed_id: value_muxed_id.or_else(|| to.and_then(|p| p.muxed_id)),
        amount,
    })
}

struct Party {
    base: String,
    muxed_id: Option<u64>,
}

impl From<&ScAddress> for Party {
    fn from(address: &ScAddress) -> Self {
        match address {
            ScAddress::MuxedAccount(m) => Party {
                base: stellar_xdr::PublicKey::PublicKeyTypeEd25519(m.ed25519.clone()).to_string(),
                muxed_id: Some(m.id),
            },
            ScAddress::MuxedContract(m) => Party {
                base: m.contract_id.to_string(),
                muxed_id: Some(m.id),
            },
            other => Party {
                base: other.to_string(),
                muxed_id: None,
            },
        }
    }
}

fn read_i128(value: &ScVal) -> Option<i128> {
    match value {
        ScVal::I128(parts) => Some((i128::from(parts.hi) << 64) | i128::from(parts.lo)),
        _ => None,
    }
}

fn read_amount(value: &ScVal) -> Result<(i128, Option<u64>), String> {
    if let Some(amount) = read_i128(value) {
        return Ok((amount, None));
    }
    let ScVal::Map(Some(ScMap(entries))) = value else {
        return Err("value is neither i128 nor an amount map".into());
    };
    let field = |wanted: &str| {
        entries.iter().find_map(|entry| match &entry.key {
            ScVal::Symbol(key) if key.to_utf8_string_lossy() == wanted => Some(&entry.val),
            _ => None,
        })
    };
    let amount = field("amount")
        .and_then(read_i128)
        .ok_or("amount map has no i128 amount")?;
    // CAP-67 also allows text and hash memos here. Those do not name an
    // account id; they stay available in the raw XDR.
    let muxed_id = match field("to_muxed_id") {
        Some(ScVal::U64(id)) => Some(*id),
        _ => None,
    };
    Ok((amount, muxed_id))
}

fn collect_addresses(value: &ScVal, out: &mut Vec<String>) {
    match value {
        ScVal::Address(address) => out.push(Party::from(address).base),
        ScVal::Vec(Some(items)) => items.iter().for_each(|v| collect_addresses(v, out)),
        ScVal::Map(Some(ScMap(entries))) => entries.iter().for_each(|entry| {
            collect_addresses(&entry.key, out);
            collect_addresses(&entry.val, out);
        }),
        _ => {}
    }
}
