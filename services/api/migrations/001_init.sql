-- Amounts are i128 (NUMERIC(39,0) plus a range check), muxed ids are u64.
CREATE DOMAIN i128 AS NUMERIC(39,0) CHECK (
  VALUE BETWEEN -170141183460469231731687303715884105728
            AND  170141183460469231731687303715884105727);
CREATE DOMAIN u64 AS NUMERIC(20,0) CHECK (VALUE BETWEEN 0 AND 18446744073709551615);

CREATE TABLE snapshots (
  id             UUID PRIMARY KEY,
  network_id     TEXT NOT NULL,
  token_id       TEXT NOT NULL,
  holder         TEXT NOT NULL,
  ledger         INTEGER NOT NULL,
  source         TEXT NOT NULL,
  ledger_hash    TEXT,
  balance_raw    i128 NOT NULL,
  decimals       INTEGER NOT NULL,
  code_hash      TEXT,
  observed_at    TIMESTAMPTZ NOT NULL,
  pinned         BOOLEAN NOT NULL DEFAULT FALSE,
  invalidated_at TIMESTAMPTZ,
  UNIQUE (network_id, token_id, holder, ledger, source)
);

CREATE TABLE runs (
  id              UUID PRIMARY KEY,
  owner_id        TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_digest  TEXT NOT NULL,
  network_id      TEXT NOT NULL,
  holder          TEXT NOT NULL,
  token_id        TEXT NOT NULL,
  baseline_id     UUID REFERENCES snapshots(id),
  observation_id  UUID REFERENCES snapshots(id),
  status          TEXT NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued','running','complete','failed','cancelled')),
  phase           TEXT CHECK (phase IN ('baseline','events','aligning','evaluating')),
  cursor          TEXT,
  covered_through INTEGER,
  indexed_partial i128,
  source_oldest   INTEGER,
  source_latest   INTEGER,
  pages           INTEGER NOT NULL DEFAULT 0,
  retries         INTEGER NOT NULL DEFAULT 0,
  error_code      TEXT,
  lease_token     UUID,
  lease_until     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at      TIMESTAMPTZ,
  finished_at     TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ NOT NULL,
  UNIQUE (owner_id, idempotency_key)
);
CREATE INDEX runs_owner_created ON runs (owner_id, created_at DESC);
CREATE INDEX runs_open ON runs (created_at) WHERE status IN ('queued','running');
CREATE INDEX runs_expiry ON runs (expires_at);

CREATE TABLE events (
  network_id  TEXT NOT NULL,
  event_id    TEXT NOT NULL,
  ledger      INTEGER NOT NULL,
  tx_hash     TEXT NOT NULL,
  event_index INTEGER NOT NULL,
  token_id    TEXT NOT NULL,
  successful  BOOLEAN NOT NULL,
  kind        TEXT NOT NULL,
  from_addr   TEXT,
  to_addr     TEXT,
  amount_raw  i128,
  muxed_id    u64,
  topics_xdr  JSONB NOT NULL,
  value_xdr   TEXT NOT NULL,
  PRIMARY KEY (network_id, event_id)
);
CREATE INDEX events_token_ledger ON events (network_id, token_id, ledger);

-- One event may support several reports.
CREATE TABLE run_events (
  run_id     UUID NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  network_id TEXT NOT NULL,
  event_id   TEXT NOT NULL,
  PRIMARY KEY (run_id, network_id, event_id),
  FOREIGN KEY (network_id, event_id) REFERENCES events (network_id, event_id)
);
CREATE INDEX run_events_event ON run_events (network_id, event_id);

CREATE TABLE reports (
  id             UUID PRIMARY KEY,
  run_id         UUID NOT NULL UNIQUE REFERENCES runs(id) ON DELETE CASCADE,
  schema_version TEXT NOT NULL,
  rule_version   TEXT NOT NULL,
  baseline_id    UUID REFERENCES snapshots(id),
  observation_id UUID REFERENCES snapshots(id),
  status         TEXT NOT NULL CHECK (status IN ('MATCH','MISMATCH','INCONCLUSIVE')),
  reason_codes   JSONB NOT NULL,
  indexed_raw    i128,
  contract_raw   i128,
  delta_raw      i128,
  report_digest  TEXT NOT NULL,
  files          JSONB NOT NULL,
  share_token    TEXT UNIQUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
