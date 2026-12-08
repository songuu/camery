CREATE TABLE camery_trends.digest_schedules (
  tenant_id text NOT NULL, config_version text NOT NULL,
  config_hash text NOT NULL CHECK (config_hash ~ '^[a-f0-9]{64}$'),
  config jsonb NOT NULL, first_date date NOT NULL, enabled boolean NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,config_version)
);
CREATE TABLE camery_trends.digests (
  tenant_id text NOT NULL, digest_id text NOT NULL, digest_date date NOT NULL,
  config_version text NOT NULL, config_hash text NOT NULL,
  generated_at timestamptz NOT NULL, record jsonb NOT NULL,
  record_digest text NOT NULL CHECK (record_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,digest_id), UNIQUE (tenant_id,digest_date,config_version),
  FOREIGN KEY (tenant_id,config_version) REFERENCES camery_trends.digest_schedules(tenant_id,config_version)
);
CREATE TABLE camery_trends.producer_inbox (
  tenant_id text NOT NULL, digest_id text NOT NULL,
  generated_at timestamptz NOT NULL, read_at timestamptz,
  PRIMARY KEY (tenant_id,digest_id),
  FOREIGN KEY (tenant_id,digest_id) REFERENCES camery_trends.digests(tenant_id,digest_id)
);
CREATE INDEX trend_producer_inbox_page ON camery_trends.producer_inbox(tenant_id,generated_at DESC,digest_id DESC);
