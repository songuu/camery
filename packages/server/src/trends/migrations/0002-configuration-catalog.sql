CREATE INDEX trend_digest_configurations_tenant_c ON camery_trends.digest_schedules(tenant_id,config_version COLLATE "C");
