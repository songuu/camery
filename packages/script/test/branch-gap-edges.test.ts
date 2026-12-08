import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { copy } from '../src/outline/node/data.js';
import { createOutlineSourceTransaction } from '../src/outline/node/source-transaction.js';
import { screenplayLineBookEntries } from '../src/screenplay/line-book-order.js';
import { renderScreenplayLineBookCsv } from '../src/screenplay/line-book-csv.js';
import { renderScreenplayScriptText } from '../src/screenplay/script-text.js';
import { createScreenplayCandidate } from '../src/screenplay/node/review.js';
import { migrateScreenplay } from '../src/screenplay/node/migrate.js';
import { grantContinuityProfile, verifyContinuityProfile } from '../src/continuity/node/native-role.js';
import { PostgresContinuityStore } from '../src/continuity/node/store.js';
import { validateQualityPolicy } from '../src/quality/policy.js';
import { createDefaultQualityPolicy } from '../src/quality/catalog.js';
import { PostgresDevelopmentBriefCatalog } from '../src/node/brief-catalog.js';
import { capture as outlineCapture } from '../src/outline/boundary.js';
import { PostgresOutlineSourceCatalog } from '../src/outline/node/source-catalog.js';
import { copy as devCopy, parse as devParse } from '../src/data.js';
import { copyOutlineFormal, captureOutlineFormal } from '../src/outline/node/formal-data.js';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { screenplayFixture } from './screenplay-support.js';
import { createScreenplayLineBook } from '../src/screenplay/line-book.js';
import { estimateScreenplayTiming } from '../src/screenplay/timing.js';

describe('@camery/script targeted edge branch coverage', () => {
  it('covers outline/node/data.ts copy error paths', () => {
    expect(() => copy('x'.repeat(100), 10)).toThrow(expect.objectContaining({ code: 'INPUT_LIMIT' }));
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    expect(() => copy(cyclic)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
  });

  it('covers outline/node/source-transaction.ts for both development and bible descriptors', async () => {
    const pool = { connect: vi.fn() } as unknown as Pool;
    const tx = createOutlineSourceTransaction(pool);
    const client = { query: vi.fn(async () => ({ rows: [] })) } as unknown as PoolClient;
    const h = 'a'.repeat(64);

    await expect(
      tx(client, {
        kind: 'development',
        tenantId: 't1',
        projectId: 'p1',
        runId: 'r1',
        runDigest: h,
        briefDigest: h,
        foundationReviewDigest: h,
        episodesReviewDigest: h,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      tx(client, {
        kind: 'bible',
        tenantId: 't1',
        projectId: 'p1',
        runId: 'r1',
        runDigest: h,
        documentId: 'doc1',
        revision: 1,
        sourceDigest: h,
        reviewDigest: h,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('covers screenplay/line-book-order.ts and line-book-csv.ts validation and formula neutralization', () => {
    const f = screenplayFixture();
    const book = structuredClone(createScreenplayLineBook(f.context, f.draft));
    const timing = structuredClone(estimateScreenplayTiming(f.context, f.draft));
    const source = {
      projectKey: 'proj-1',
      candidateId: 'cand-1',
      variant: 'candidate' as const,
      outputDigest: 'a'.repeat(64),
      reportDigest: 'b'.repeat(64),
    };

    // Formula neutralization (=, +, -, @, leading tab)
    const formulaBook = structuredClone(book);
    formulaBook.speakers[0]!.lines[0]!.text = '=HYPERLINK("http://x")';
    formulaBook.speakers[0]!.lines[0]!.delivery = '\twhisper';
    const csv = renderScreenplayLineBookCsv({ lineBook: formulaBook, timing, source });
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain(`"'\twhisper"`);

    // line-book-order validation branches
    expect(() => screenplayLineBookEntries({ ...book, lineCount: book.lineCount + 1 }, 'op')).toThrow();
    expect(() =>
      screenplayLineBookEntries({ ...book, speakers: [book.speakers[0]!, structuredClone(book.speakers[0]!)] }, 'op'),
    ).toThrow();
    const badLip = structuredClone(book);
    badLip.speakers[0]!.lines[0]!.lipSync = badLip.speakers[0]!.lines[0]!.kind === 'on_screen' ? 'never' : 'eligible_if_visible';
    expect(() => screenplayLineBookEntries(badLip, 'op')).toThrow();
    const dupLine = structuredClone(book);
    dupLine.speakers[0]!.lines.push(structuredClone(dupLine.speakers[0]!.lines[0]!));
    expect(() => screenplayLineBookEntries(dupLine, 'op')).toThrow();
    const missingLine = structuredClone(book);
    missingLine.speakers[0]!.lines.pop();
    expect(() => screenplayLineBookEntries(missingLine, 'op')).toThrow();
    const badOrder = structuredClone(book);
    badOrder.order[0] = 'nonexistent-line';
    expect(() => screenplayLineBookEntries(badOrder, 'op')).toThrow();

    // line-book-csv validation branches
    expect(() => renderScreenplayLineBookCsv({ lineBook: book, timing: { ...timing, episodeId: f.id('other-ep') }, source })).toThrow();
    const badRange = structuredClone(timing);
    badRange.total.minMs = badRange.total.maxMs + 10;
    expect(() => renderScreenplayLineBookCsv({ lineBook: book, timing: badRange, source })).toThrow();
    const dupScene = structuredClone(timing);
    dupScene.scenes.push(structuredClone(dupScene.scenes[0]!));
    expect(() => renderScreenplayLineBookCsv({ lineBook: book, timing: dupScene, source })).toThrow();
    const dupBeat = structuredClone(timing);
    dupBeat.scenes[0]!.beats.push(structuredClone(dupBeat.scenes[0]!.beats[0]!));
    expect(() => renderScreenplayLineBookCsv({ lineBook: book, timing: dupBeat, source })).toThrow();
    const mismatchLine = structuredClone(timing);
    const firstBeatWithLine = mismatchLine.scenes[0]!.beats.find(b => b.lines.length > 0)!;
    firstBeatWithLine.lines[0]!.lineId = 'wrong-line-id';
    expect(() => renderScreenplayLineBookCsv({ lineBook: book, timing: mismatchLine, source })).toThrow();
    const shortTiming = structuredClone(timing);
    shortTiming.scenes[0]!.beats.find(b => b.lines.length > 0)!.lines = [];
    expect(() => renderScreenplayLineBookCsv({ lineBook: book, timing: shortTiming, source })).toThrow();
  });

  it('covers screenplay/node/migrate.ts error, disconnect, checksum, and cleanup branches', async () => {
    // 1. connect failure
    await expect(
      migrateScreenplay({ connect: vi.fn(async () => { throw new Error('conn'); }) } as unknown as Pool),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    // 2. native_ready false -> INCOMPLETE
    const makeClient = (impl: (sql: string) => Promise<{ rows: unknown[] }>) =>
      Object.assign(new EventEmitter(), { query: vi.fn(impl), release: vi.fn() });

    const c1 = makeClient(async sql => (sql.includes('native_ready') ? { rows: [{ native_ready: false }] } : { rows: [] }));
    await expect(migrateScreenplay({ connect: vi.fn(async () => c1) } as unknown as Pool)).rejects.toMatchObject({ code: 'INCOMPLETE' });

    // 3. checksum mismatch -> CONFLICT
    const c2 = makeClient(async sql => {
      if (sql.includes('native_ready')) return { rows: [{ native_ready: true }] };
      if (sql.includes('FROM camery_screenplay.migrations')) return { rows: [{ version: 1, checksum: '0'.repeat(64) }] };
      return { rows: [] };
    });
    await expect(migrateScreenplay({ connect: vi.fn(async () => c2) } as unknown as Pool)).rejects.toMatchObject({ code: 'CONFLICT' });

    // 4. fresh install + client error emission + rollback failure + cleanup failures
    const c3 = makeClient(async sql => {
      if (sql.includes('native_ready')) return { rows: [{ native_ready: true }] };
      if (sql === 'COMMIT') c3.emit('error', new Error('disconnect'));
      return { rows: [] };
    });
    await expect(migrateScreenplay({ connect: vi.fn(async () => c3) } as unknown as Pool)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const c4 = makeClient(async sql => {
      if (sql.includes('native_ready')) throw new Error('boom');
      if (sql === 'ROLLBACK') throw new Error('rb');
      return { rows: [] };
    });
    vi.spyOn(c4, 'removeListener').mockImplementation(() => { throw new Error('rem'); });
    c4.release.mockImplementation(() => { throw new Error('rel'); });
    await expect(migrateScreenplay({ connect: vi.fn(async () => c4) } as unknown as Pool)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
  });

  it('covers continuity/node/native-role.ts grant and verify branches across profiles', async () => {
    await expect(grantContinuityProfile({} as Pool, 'BAD-ROLE', 'review')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      grantContinuityProfile({ connect: vi.fn(async () => { throw new Error('down'); }) } as unknown as Pool, 'app_role', 'review'),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const makeClient = (impl: (sql: string) => Promise<{ rows: unknown[] }>) =>
      Object.assign(new EventEmitter(), { query: vi.fn(impl), release: vi.fn() });

    // review & native_review & adopter happy paths
    for (const profile of ['review', 'native_review', 'adopter'] as const) {
      const c = makeClient(async sql =>
        sql.includes('pg_get_serial_sequence')
          ? { rows: [{ changes: 'camery_versioning.changes_seq', history: 'camery_versioning.history_seq' }] }
          : { rows: [] },
      );
      await expect(grantContinuityProfile({ connect: vi.fn(async () => c) } as unknown as Pool, 'camery_app', profile)).resolves.toBeUndefined();
    }

    // adopter bad sequence & duplicate sequence & broken disconnect & release error
    const cBadSeq = makeClient(async sql =>
      sql.includes('pg_get_serial_sequence') ? { rows: [{ changes: 'bad', history: 'bad' }] } : { rows: [] },
    );
    await expect(grantContinuityProfile({ connect: vi.fn(async () => cBadSeq) } as unknown as Pool, 'camery_app', 'adopter')).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const cDupSeq = makeClient(async sql =>
      sql.includes('pg_get_serial_sequence')
        ? { rows: [{ changes: 'camery_versioning.same_seq', history: 'camery_versioning.same_seq' }] }
        : { rows: [] },
    );
    await expect(grantContinuityProfile({ connect: vi.fn(async () => cDupSeq) } as unknown as Pool, 'camery_app', 'adopter')).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const cBroken = makeClient(async sql => {
      if (sql === 'BEGIN') cBroken.emit('error', new Error('net'));
      return { rows: [] };
    });
    vi.spyOn(cBroken, 'removeListener').mockImplementation(() => { throw new Error('rem'); });
    cBroken.release.mockImplementation(() => { throw new Error('rel'); });
    await expect(grantContinuityProfile({ connect: vi.fn(async () => cBroken) } as unknown as Pool, 'camery_app', 'review')).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    // verifyContinuityProfile allowed=true, allowed=false, query throw
    await expect(
      verifyContinuityProfile({ query: vi.fn(async () => ({ rows: [{ allowed: true }] })) } as unknown as Pool, 'adopter'),
    ).resolves.toBeUndefined();
    await expect(
      verifyContinuityProfile({ query: vi.fn(async () => ({ rows: [{ allowed: false }] })) } as unknown as Pool, 'review'),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(
      verifyContinuityProfile({ query: vi.fn(async () => { throw new Error('pg err'); }) } as unknown as Pool, 'native_review'),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
  });

  it('covers continuity/node/store, quality/policy, node/brief-catalog, outline/boundary, and idempotent screenplay migration edges', async () => {
    // 1. quality/policy.ts surnamePrefixes whitespace guard
    const badPolicy = structuredClone(createDefaultQualityPolicy());
    badPolicy.naming.surnamePrefixes = [' 林'];
    expect(() => validateQualityPolicy(badPolicy)).toThrow(expect.objectContaining({ code: 'INVALID_REFERENCE' }));

    // 2. outline/boundary.ts root path error + non-JsonBoundaryError
    expect(() => outlineCapture(z.string(), 123, 'op')).toThrow(expect.objectContaining({ path: '$' }));
    const hostile = new Proxy({}, { ownKeys() { throw new Error('boom'); } });
    expect(() => outlineCapture(z.unknown(), hostile, 'op')).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));

    // 3. node/brief-catalog.ts invalid cursors, >21 overflow, foreign tenant row, and >20 nextCursor
    const emptyPool = { query: vi.fn(async () => ({ rows: [] })) } as unknown as Pool;
    const catalog = new PostgresDevelopmentBriefCatalog(emptyPool);
    await expect(catalog.list({ tenantId: 't1', projectId: 'p1', cursor: 'bad!cursor' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(catalog.list({ tenantId: 't1', projectId: 'p1', cursor: 'AA' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const foreignCursor = Buffer.from(JSON.stringify({ version: 1, scope: '0'.repeat(64), briefId: 'b1' })).toString('base64url');
    await expect(catalog.list({ tenantId: 't1', projectId: 'p1', cursor: foreignCursor })).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    const makeRow = (i: number, tenantId = 't1') => ({
      tenant_id: tenantId,
      project_id: 'p1',
      brief_id: `brief-${String(i).padStart(2, '0')}`,
      revision: '1',
      idea_preview: 'Idea preview text',
      actor_id: 'actor-1',
      created_at: '2026-12-08T10:00:00.000Z',
    });
    const overPool = { query: vi.fn(async () => ({ rows: Array.from({ length: 22 }, (_, i) => makeRow(i)) })) } as unknown as Pool;
    await expect(new PostgresDevelopmentBriefCatalog(overPool).list({ tenantId: 't1', projectId: 'p1' })).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const foreignRowPool = { query: vi.fn(async () => ({ rows: [makeRow(0, 'other-tenant')] })) } as unknown as Pool;
    await expect(new PostgresDevelopmentBriefCatalog(foreignRowPool).list({ tenantId: 't1', projectId: 'p1' })).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const pagePool = { query: vi.fn(async () => ({ rows: Array.from({ length: 21 }, (_, i) => makeRow(i)) })) } as unknown as Pool;
    const page1 = await new PostgresDevelopmentBriefCatalog(pagePool).list({ tenantId: 't1', projectId: 'p1' });
    expect(page1.items).toHaveLength(20);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await new PostgresDevelopmentBriefCatalog(emptyPool).list({ tenantId: 't1', projectId: 'p1', cursor: page1.nextCursor! });
    expect(page2.items).toHaveLength(0);

    // 4. continuity/node/store.ts constructor, disconnect, cardinality, scope mismatch, and readForAdoption guards
    expect(() => new PostgresContinuityStore(emptyPool, { previousFor: 'bad' as never })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    const host = {
      scope: { tenantId: 't1', projectId: 'p1' },
      actor: { kind: 'human' as const, id: 'editor' },
      at: '2026-12-08T10:00:00.000Z',
      authorize: () => true,
    };
    const key = { tenantId: 't1', projectId: 'p1', candidateId: 'c1' };

    const downStore = new PostgresContinuityStore({ connect: vi.fn(async () => { throw new Error('down'); }) } as unknown as Pool);
    await expect(downStore.read(key, host)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const cBroken = Object.assign(new EventEmitter(), {
      query: vi.fn(async (sql: string) => {
        if (sql === 'COMMIT') cBroken.emit('error', new Error('net'));
        if (sql.includes('FROM camery_continuity.candidates')) return { rows: [{}, {}] };
        return { rows: [] };
      }),
      release: vi.fn(() => { throw new Error('rel'); }),
    });
    vi.spyOn(cBroken, 'removeListener').mockImplementation(() => { throw new Error('rem'); });
    const brokenStore = new PostgresContinuityStore({ connect: vi.fn(async () => cBroken) } as unknown as Pool);
    await expect(brokenStore.read(key, host)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const cRollback = Object.assign(new EventEmitter(), {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FROM camery_continuity.candidates')) throw new Proxy({}, { getPrototypeOf() { throw new Error('opaque'); } });
        if (sql === 'ROLLBACK') throw new Error('rb');
        return { rows: [] };
      }),
      release: vi.fn(),
    });
    await expect(new PostgresContinuityStore({ connect: vi.fn(async () => cRollback) } as unknown as Pool).read(key, host)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const cAdopt = { query: vi.fn(async () => ({ rows: [] })) } as unknown as PoolClient;
    await expect(downStore.readForAdoption(cAdopt, key, host)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const cAdoptDup = { query: vi.fn(async () => ({ rows: [{ tenant_id: 't1', project_id: 'p1', candidate_id: 'c1' }, { tenant_id: 't1', project_id: 'p1', candidate_id: 'c1' }] })) } as unknown as PoolClient;
    await expect(downStore.readForAdoption(cAdoptDup, key, host)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    const cAdoptForeign = { query: vi.fn(async () => ({ rows: [{ tenant_id: 'other', project_id: 'p1', candidate_id: 'c1' }] })) } as unknown as PoolClient;
    await expect(downStore.readForAdoption(cAdoptForeign, key, host)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    // 5. screenplay/node/migrate.ts idempotent already-applied migration path
    const sqlText = await readFile(new URL('../src/screenplay/node/migrations/0001-screenplay.sql', import.meta.url), 'utf8');
    const checksum = createHash('sha256').update(sqlText).digest('hex');
    const cApplied = Object.assign(new EventEmitter(), {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('native_ready')) return { rows: [{ native_ready: true }] };
        if (sql.includes('FROM camery_screenplay.migrations')) return { rows: [{ version: 1, checksum }] };
        return { rows: [] };
      }),
      release: vi.fn(),
    });
    await expect(migrateScreenplay({ connect: vi.fn(async () => cApplied) } as unknown as Pool)).resolves.toBeUndefined();

    // 6. data.ts & outline/node/formal-data.ts error fallback branches
    expect(() => devCopy(hostile)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => devParse({ safeParse() { throw new Error('bad'); } } as unknown as z.ZodType, {}, 'op')).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => copyOutlineFormal(hostile)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => captureOutlineFormal({ safeParse() { throw new Error('bad'); } } as unknown as z.ZodType, {}, 'op')).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));

    // 7. outline/node/source-catalog.ts remaining branches (missing value descriptor, bible mismatch, runId mismatch, non-earlier order, 21-row cursor)
    const h = 'a'.repeat(64);
    const makeBibleRow = (i: number, overrides: Record<string, unknown> = {}) => ({
      kind: 'bible',
      tenant_id: 't1',
      project_id: 'p1',
      run_id: `run-${String(99 - i).padStart(2, '0')}`,
      run_digest: h,
      created_at: `2026-12-08T10:00:${String(59 - i).padStart(2, '0')}.000000Z`,
      document_id: 'doc-1',
      source_tenant_id: 't1',
      source_project_id: 'p1',
      source_document_id: 'doc-1',
      source_kind: 'novel',
      plan_source_kind: 'novel',
      revision: '1',
      source_digest: h,
      candidate_digest: h,
      review_status: 'confirmed',
      review_digest: h,
      ...overrides,
    });
    const getterResult = Object.defineProperty({}, 'rows', { get() { return []; }, enumerable: true });
    await expect(
      new PostgresOutlineSourceCatalog({ query: vi.fn(async () => getterResult) } as unknown as Pool).list({ tenantId: 't1', projectId: 'p1', kind: 'bible' }),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    await expect(
      new PostgresOutlineSourceCatalog({ query: vi.fn(async () => ({ rows: [makeBibleRow(0, { plan_source_kind: 'script' })] })) } as unknown as Pool).list({ tenantId: 't1', projectId: 'p1', kind: 'bible' }),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    await expect(
      new PostgresOutlineSourceCatalog({ query: vi.fn(async () => ({ rows: [makeBibleRow(0, { run_id: 'wrong-run' })] })) } as unknown as Pool).list({ tenantId: 't1', projectId: 'p1', kind: 'bible', runId: 'expected-run' }),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    await expect(
      new PostgresOutlineSourceCatalog({ query: vi.fn(async () => ({ rows: [makeBibleRow(1), makeBibleRow(0)] })) } as unknown as Pool).list({ tenantId: 't1', projectId: 'p1', kind: 'bible' }),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    await expect(
      new PostgresOutlineSourceCatalog({ query: vi.fn(async () => ({ rows: [makeBibleRow(0, { created_at: '2026-99-99T00:00:00.000000Z' })] })) } as unknown as Pool).list({ tenantId: 't1', projectId: 'p1', kind: 'bible' }),
    ).rejects.toMatchObject({ code: 'STORAGE_FAILED' });

    const biblePage = await new PostgresOutlineSourceCatalog({
      query: vi.fn(async () => ({ rows: Array.from({ length: 21 }, (_, i) => makeBibleRow(i)) })),
    } as unknown as Pool).list({ tenantId: 't1', projectId: 'p1', kind: 'bible' });
    expect(biblePage.items).toHaveLength(20);
    expect(biblePage.nextCursor).not.toBeNull();

    // 8. screenplay/line-book-order.ts, script-text.ts, and node/review.ts final branch edges
    const sf = screenplayFixture();
    const sBook = structuredClone(createScreenplayLineBook(sf.context, sf.draft));
    const sTiming = structuredClone(estimateScreenplayTiming(sf.context, sf.draft));
    const narrBook = structuredClone(sBook);
    narrBook.speakers[0]!.lines[0]!.kind = 'narration';
    narrBook.speakers[0]!.lines[0]!.lipSync = 'never';
    expect(screenplayLineBookEntries(narrBook, 'op').length).toBe(narrBook.lineCount);

    expect(() => renderScreenplayScriptText({ draft: sf.draft, timing: sTiming, lineBook: { ...sBook, title: 'Different' } })).toThrow();
    expect(() => renderScreenplayScriptText({ draft: sf.draft, timing: sTiming, lineBook: { ...sBook, speakers: [sBook.speakers[0]!, structuredClone(sBook.speakers[0]!)] } })).toThrow();
    const badNarrBook = structuredClone(sBook);
    badNarrBook.speakers[0]!.lines[0]!.kind = 'narration';
    badNarrBook.speakers[0]!.lines[0]!.lipSync = 'eligible_if_visible';
    expect(() => renderScreenplayScriptText({ draft: sf.draft, timing: sTiming, lineBook: badNarrBook })).toThrow();
    const shortBook = structuredClone(sBook);
    shortBook.speakers[0]!.lines.pop();
    expect(() => renderScreenplayScriptText({ draft: sf.draft, timing: sTiming, lineBook: shortBook })).toThrow();
    const badDraft = structuredClone(sf.draft);
    badDraft.scenes[0]!.beats[1]!.lines[0]!.id = badDraft.scenes[0]!.beats[0]!.id;
    expect(() => createScreenplayCandidate({ tenantId: 't1', projectId: 'p1' }, sf.context, badDraft)).toThrow();
  });
});
