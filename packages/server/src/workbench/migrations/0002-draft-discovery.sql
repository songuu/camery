ALTER TABLE camery_workbench.drafts
  ADD COLUMN discovery_sequence bigint GENERATED ALWAYS AS IDENTITY;
CREATE INDEX drafts_author_discovery_fence ON camery_workbench.drafts
  (tenant_id, project_id, author_id, discovery_sequence DESC);
