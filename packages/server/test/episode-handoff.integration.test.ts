import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import type { SessionIdentity, SessionStore } from '@camery/access';
import {
  prepareEpisodeApprovalSubmission,
  type EpisodeApprovalRecord,
  type EpisodeApprovalServiceReceipt,
} from '@camery/ir/episode-approval-record';
import type {
  EpisodeDeliveryServiceReceipt,
  EpisodeDeliverySubmissionCommand,
} from '@camery/ir/episode-delivery';
import { createApplication } from '../src/app.js';
import { migrateEpisodeHandoff } from '../src/episode-handoff-migrate.js';
import {
  PostgresEpisodeApprovalStore,
  PostgresEpisodeDeliveryStore,
} from '../src/episode-handoff-store.js';

const DATABASE_URL = process.env['CAMERY_TEST_DATABASE_URL'];
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('EpisodeHandoff real PostgreSQL HTTP integration', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await migrateEpisodeHandoff(pool);
    // Second call must be idempotent
    await migrateEpisodeHandoff(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('persists monotonic approval & delivery receipts in PostgreSQL and replays idempotently across app restarts', async () => {
    const tenantId = `tenant-eh-${randomUUID().slice(0, 8)}`;
    const projectId = `proj-eh-${randomUUID().slice(0, 8)}`;
    const token = 'cmry_' + randomUUID().replace(/-/g, '') + 'A'.repeat(11);
    const sessions = new Map<string, SessionIdentity>([
      [
        createHash('sha256').update(token).digest('hex'),
        {
          tenantId,
          userId: 'reviewer-pg-1',
          sessionId: 'sess-pg-1',
          grants: [{ projectId, role: 'reviewer' }],
        },
      ],
    ]);
    const sessionStore: SessionStore = {
      async lookup(t, h) {
        const found = sessions.get(h);
        return found && found.tenantId === t ? found : null;
      },
      async revoke() {},
    };

    const approvals = new PostgresEpisodeApprovalStore(pool);
    const deliveries = new PostgresEpisodeDeliveryStore(pool);

    const record: EpisodeApprovalRecord = {
      contractVersion: 1,
      ruleVersion: 'episode-approval-record-v1',
      sourceDigest: 'a'.repeat(64),
      episode: { id: 'ep_pg_1', version: 1 },
      rendition: { id: 'ren_pg_1', version: 1 },
      decisions: [
        {
          key: 'scriptFinal',
          state: 'approved',
          actorId: 'reviewer-pg-1',
          role: 'reviewer',
          reason: 'PG verified approval',
          recordedAt: '2026-12-08T10:15:00.000Z',
          evidenceDigest: 'b'.repeat(64),
        },
        { key: 'directorReview', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
        { key: 'producerBudget', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
        { key: 'legalSignoff', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
        { key: 'designPartner', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
        { key: 'runtimeAcceptance', state: 'pending', actorId: null, role: null, reason: null, recordedAt: null, evidenceDigest: null },
      ],
      approvalDigest: 'a'.repeat(64),
      meaning: 'approval_record_only_no_release_or_adoption',
    };

    const approvalCmd1 = prepareEpisodeApprovalSubmission(record, 'pg-app-1');
    const approvalCmd2 = prepareEpisodeApprovalSubmission(record, 'pg-app-2');
    const deliveryCmd1: EpisodeDeliverySubmissionCommand = {
      contractVersion: 1,
      operation: 'episode_delivery_submission',
      requestKey: 'pg-del-1',
      sourceDigest: 'c'.repeat(64),
      episode: { id: 'ep_pg_1', version: 1 },
      rendition: { id: 'ren_pg_1', version: 1 },
      format: 'otio',
      action: 'submit_for_review',
      reason: 'PG verified delivery',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'episode_delivery_submission_command_declaration_only',
    };

    let receipt1: EpisodeApprovalServiceReceipt;
    let delReceipt1: EpisodeDeliveryServiceReceipt;

    const app1 = await createApplication({
      tenantId,
      store: sessionStore,
      episodeHandoff: { tenantId, approvals, deliveries },
    });
    try {
      const f1 = app1.getHttpAdapter().getInstance();
      const r1 = await f1.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/episode-approvals/submit`,
        headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'pg-app-1' },
        payload: approvalCmd1,
      });
      expect(r1.statusCode).toBe(201);
      receipt1 = r1.json().data;
      expect(receipt1.serverRevision).toBe('1');
      expect(receipt1.state).toBe('accepted');
      expect(receipt1.authorization).toBe('verified');
      expect(receipt1.auditEventDigest).toMatch(/^[a-f0-9]{64}$/);

      const r2 = await f1.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/episode-approvals/submit`,
        headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'pg-app-2' },
        payload: approvalCmd2,
      });
      expect(r2.statusCode).toBe(201);
      expect(r2.json().data.serverRevision).toBe('2');

      const d1 = await f1.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/episode-deliveries/submit`,
        headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'pg-del-1' },
        payload: deliveryCmd1,
      });
      expect(d1.statusCode).toBe(201);
      delReceipt1 = d1.json().data;
      expect(delReceipt1.serverRevision).toBe('1');
      expect(delReceipt1.state).toBe('accepted');
    } finally {
      await app1.close();
    }

    // Fresh application instance ("restart") recovers persisted receipts from PostgreSQL
    const app2 = await createApplication({
      tenantId,
      store: sessionStore,
      episodeHandoff: { tenantId, approvals, deliveries },
    });
    try {
      const f2 = app2.getHttpAdapter().getInstance();
      const getApp = await f2.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/episode-approvals/receipts/pg-app-1`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(getApp.statusCode).toBe(200);
      expect(getApp.json().data).toEqual(receipt1!);

      const replayApp = await f2.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/episode-approvals/submit`,
        headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'pg-app-1' },
        payload: approvalCmd1,
      });
      expect(replayApp.statusCode).toBe(201);
      expect(replayApp.json().data).toEqual(receipt1!);

      const getDel = await f2.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/episode-deliveries/receipts/pg-del-1`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(getDel.statusCode).toBe(200);
      expect(getDel.json().data).toEqual(delReceipt1!);
    } finally {
      await app2.close();
    }
  });
});
