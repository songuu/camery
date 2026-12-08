CREATE SCHEMA IF NOT EXISTS camery_episode_handoff;

CREATE TABLE IF NOT EXISTS camery_episode_handoff.migrations (
  version integer PRIMARY KEY,
  checksum text NOT NULL
);

CREATE TABLE IF NOT EXISTS camery_episode_handoff.approval_receipts (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  request_key text NOT NULL,
  request_digest text NOT NULL,
  source_digest text NOT NULL,
  server_revision bigint NOT NULL CHECK (server_revision >= 1),
  actor_id text NOT NULL,
  actor_role text NOT NULL,
  audit_event_digest text NOT NULL,
  receipt jsonb NOT NULL,
  audit_event jsonb NOT NULL,
  command jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, project_id, request_key)
);

CREATE INDEX IF NOT EXISTS approval_receipts_project_rev_idx
  ON camery_episode_handoff.approval_receipts (tenant_id, project_id, server_revision DESC);

CREATE TABLE IF NOT EXISTS camery_episode_handoff.delivery_receipts (
  tenant_id text NOT NULL,
  project_id text NOT NULL,
  request_key text NOT NULL,
  request_digest text NOT NULL,
  source_digest text NOT NULL,
  server_revision bigint NOT NULL CHECK (server_revision >= 1),
  actor_id text NOT NULL,
  actor_role text NOT NULL,
  receipt jsonb NOT NULL,
  command jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, project_id, request_key)
);

CREATE INDEX IF NOT EXISTS delivery_receipts_project_rev_idx
  ON camery_episode_handoff.delivery_receipts (tenant_id, project_id, server_revision DESC);
