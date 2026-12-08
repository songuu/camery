CREATE SCHEMA IF NOT EXISTS camery_intake;
CREATE SCHEMA IF NOT EXISTS camery_trends;
CREATE TABLE camery_intake.batches (
  tenant_id text NOT NULL, collector_id text NOT NULL, idempotency_key text NOT NULL,
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL, record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  received_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,collector_id,idempotency_key)
);
CREATE TABLE camery_trends.items (
  tenant_id text NOT NULL, item_id text NOT NULL, created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,item_id)
);
CREATE TABLE camery_trends.item_keys (
  tenant_id text NOT NULL, key_digest text NOT NULL CHECK (key_digest ~ '^[a-f0-9]{64}$'),
  key_text text NOT NULL, item_id text NOT NULL,
  PRIMARY KEY (tenant_id,key_digest),
  FOREIGN KEY (tenant_id,item_id) REFERENCES camery_trends.items(tenant_id,item_id)
);
CREATE INDEX trend_keys_item ON camery_trends.item_keys(tenant_id,item_id);
CREATE TABLE camery_trends.signals (
  tenant_id text NOT NULL, signal_id text NOT NULL, item_id text NOT NULL, collector_id text NOT NULL,
  idempotency_key text NOT NULL, signal_digest text NOT NULL CHECK (signal_digest ~ '^[a-f0-9]{64}$'),
  collected_at timestamptz NOT NULL, received_at timestamptz NOT NULL,
  record jsonb NOT NULL, raw_record jsonb NOT NULL, record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,signal_id),
  FOREIGN KEY (tenant_id,item_id) REFERENCES camery_trends.items(tenant_id,item_id),
  FOREIGN KEY (tenant_id,collector_id,idempotency_key) REFERENCES camery_intake.batches(tenant_id,collector_id,idempotency_key) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX trend_signals_item_time ON camery_trends.signals(tenant_id,item_id,collected_at,signal_id);
CREATE INDEX trend_signals_collector_time ON camery_trends.signals(tenant_id,collector_id,received_at);
