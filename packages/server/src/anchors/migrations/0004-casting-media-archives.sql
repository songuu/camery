-- Raw candidate output and its immutable original receipt commit atomically. No formal Asset/adoption is implied.
ALTER TABLE camery_anchor_casting.launches ADD CONSTRAINT casting_launch_media_identity UNIQUE (tenant_id,project_key,preparation_id,task_id);
CREATE TABLE camery_anchor_casting.media_archives (
  tenant_id text NOT NULL,
  project_key text NOT NULL,
  preparation_id text NOT NULL,
  task_id text NOT NULL,
  candidate_id text NOT NULL,
  object_key text NOT NULL,
  request_digest text NOT NULL CHECK (length(request_digest)=64 AND request_digest ~ '^[a-f0-9]{64}$'),
  binding_digest text NOT NULL CHECK (length(binding_digest)=64 AND binding_digest ~ '^[a-f0-9]{64}$'),
  terminal_digest text NOT NULL CHECK (length(terminal_digest)=64 AND terminal_digest ~ '^[a-f0-9]{64}$'),
  media_sha256 text NOT NULL CHECK (length(media_sha256)=64 AND media_sha256 ~ '^[a-f0-9]{64}$'),
  media_bytes integer NOT NULL CHECK (media_bytes BETWEEN 1 AND 67108864),
  media bytea NOT NULL CHECK (octet_length(media)=media_bytes),
  receipt jsonb NOT NULL CHECK (jsonb_typeof(receipt)='object' AND octet_length(receipt::text)<=32768),
  receipt_digest text NOT NULL CHECK (length(receipt_digest)=64 AND receipt_digest ~ '^[a-f0-9]{64}$'),
  archived_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,task_id,candidate_id),
  UNIQUE (tenant_id,object_key),
  FOREIGN KEY (tenant_id,project_key,preparation_id,task_id) REFERENCES camery_anchor_casting.launches(tenant_id,project_key,preparation_id,task_id),
  FOREIGN KEY (tenant_id,project_key,candidate_id) REFERENCES camery_anchor_casting.identities(tenant_id,project_key,identity_id)
);
