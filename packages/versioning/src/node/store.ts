import { StableId } from '@camery/ir';
import { sql, type SQL } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import { adoptChangeSet, createVersionState, restoreVersionState, rejectChangeSet, submitChangeSet } from '../engine';
import { VersioningError } from '../errors';
import { synchronousGrant } from '../grants';
import { jsonSignature, nextVersion } from '../objects';
import type { AdoptOptions, AdoptionRecord, ChangeResult, ObjectRevision, StoredChange, VersionState } from '../types';
import { VersionPersistenceError } from './types';
import type { PersistedAdoptOptions, PersistedChangeResult, PersistedSubmitOptions, StoredVersionState, VersionAdoptionGuard, VersionProjectKey, VersionTransactionContext, VersionTransactionReceipt, VersionWriteExpectation } from './types';

type Executor = Pick<NodePgDatabase, 'execute'>;
type ProjectRow = { package_id: string; initial_revision: string; head_revision: string; write_version: string };
const where = (key: VersionProjectKey): SQL => sql`tenant_id=${key.tenantId} AND project_id=${key.projectId}`;
const json = (value: unknown): SQL => sql`${jsonSignature(value)}::jsonb`;
function projectKey(input: VersionProjectKey): Readonly<VersionProjectKey> {
  const key = { tenantId: input?.tenantId, projectId: input?.projectId };
  if (!StableId.safeParse(key.tenantId).success || !StableId.safeParse(key.projectId).success) throw new VersionPersistenceError('INVALID_KEY', 'validate', String(key.projectId));
  return Object.freeze(key);
}
function number(value: string, project: string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1) throw new VersionPersistenceError('CORRUPT_STATE', 'read numeric revision', project);
  return result;
}
function authority(key: VersionProjectKey, options: PersistedAdoptOptions): AdoptOptions {
  const actor = Object.freeze(structuredClone(options.actor)); const scope = Object.freeze(structuredClone(options.scope));
  const at = options.at; const authorize = options.authorize;
  return { actor, scope, at, authorize: (principal, grantedScope) => typeof authorize === 'function' && synchronousGrant(authorize(principal, key, grantedScope)) };
}
function captureExpectation(options: { expectation?: VersionWriteExpectation }, key: VersionProjectKey): Readonly<VersionWriteExpectation> | undefined {
  try {
    const property = Object.getOwnPropertyDescriptor(options, 'expectation');
    if (!property) {
      if ('expectation' in options) throw new Error();
      return undefined;
    }
    if (!('value' in property)) throw new Error();
    const input: unknown = property.value;
    if (input === undefined) return undefined;
    if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw new Error();
    const fields = Object.getOwnPropertyDescriptors(input);
    if (Reflect.ownKeys(fields).length !== 2) throw new Error();
    const revision = fields['expectedSnapshotRevision']; const write = fields['expectedWriteVersion'];
    if (!revision || !write || !('value' in revision) || !('value' in write) || !revision.enumerable || !write.enumerable
      || !Number.isSafeInteger(revision.value) || revision.value < 1 || !Number.isSafeInteger(write.value) || write.value < 1) throw new Error();
    return Object.freeze({ expectedSnapshotRevision: revision.value as number, expectedWriteVersion: write.value as number });
  } catch { throw new VersionPersistenceError('INVALID_EXPECTATION', 'capture write expectation', key.projectId); }
}
type ReplayCheck = (state: VersionState) => boolean;
type OwnedReceipt = (client: PoolClient, result: Readonly<PersistedChangeResult>) => Promise<void>;
function checkExpectation(before: StoredVersionState, expected: Readonly<VersionWriteExpectation> | undefined, replay: ReplayCheck | undefined, key: VersionProjectKey, operation: string): void {
  // Recover a known immutable request/irreversible adoption before applying a stale client CAS. The engine still authorizes adoption below.
  if (!expected || replay?.(before.state)) return;
  if (before.state.head.revision.number !== expected.expectedSnapshotRevision) throw new VersionPersistenceError('SNAPSHOT_STALE', operation, key.projectId);
  if (before.writeVersion !== expected.expectedWriteVersion) throw new VersionPersistenceError('WRITE_VERSION_CONFLICT', operation, key.projectId);
}
function captureReceipt(receipt: VersionTransactionReceipt, key: VersionProjectKey, operation: string): VersionTransactionReceipt {
  if (typeof receipt !== 'function') throw new VersionPersistenceError('INVALID_RECEIPT', operation, key.projectId);
  return receipt;
}
function transactionEnvelope(project: Readonly<VersionProjectKey>, expectation: Readonly<VersionWriteExpectation> | undefined) {
  return Object.freeze({ project, ...(expectation ? { expectation } : {}) });
}
function knownVersionFailure(error: unknown): error is VersionPersistenceError | VersioningError {
  try { return error instanceof VersionPersistenceError || error instanceof VersioningError; }
  catch { return false; }
}
function databaseCode(error: unknown): string | undefined {
  try {
    if (!error || typeof error !== 'object') return undefined;
    const cause = Object.getOwnPropertyDescriptor(error, 'cause');
    if (cause && !('value' in cause)) return undefined;
    const source: unknown = cause ? cause.value : error;
    if (!source || typeof source !== 'object') return undefined;
    const code = Object.getOwnPropertyDescriptor(source, 'code');
    if (code && 'value' in code && typeof code.value === 'string' && code.value.length === 5 && /^[0-9A-Z]{5}$/.test(code.value)) return code.value;
  } catch { /* An unknown proxy or driver exception must not expose its own getters or trap failure. */ }
  return undefined;
}

/** Server-only adapter: callers can submit requests, never client-supplied VersionState or whole-state replacements. */
export class PostgresVersionStore {
  private readonly db: NodePgDatabase;
  constructor(private readonly pool: Pool) { this.db = drizzle(pool); }
  private async operation<T>(key: VersionProjectKey, operation: string, execute: () => Promise<T>): Promise<T> {
    try { return await execute(); }
    catch (error) {
      if (knownVersionFailure(error)) throw error;
      // Drizzle errors include SQL parameters; preserve a safe SQLSTATE rather than leaking content or credentials.
      throw new VersionPersistenceError('DATABASE_ERROR', operation, key.projectId, databaseCode(error));
    }
  }
  private async load(tx: Executor, key: VersionProjectKey, row: ProjectRow): Promise<StoredVersionState> {
    const snapshots = await tx.execute<{ package: unknown }>(sql`SELECT package FROM camery_versioning.snapshots WHERE ${where(key)} AND revision=${row.head_revision}`);
    const changes = await tx.execute<{ record: StoredChange }>(sql`SELECT record FROM camery_versioning.changes WHERE ${where(key)} ORDER BY sequence`);
    const revisions = await tx.execute<{ record: ObjectRevision }>(sql`SELECT record FROM camery_versioning.object_revisions WHERE ${where(key)} ORDER BY sequence`);
    const adoptions = await tx.execute<{ record: AdoptionRecord }>(sql`SELECT record FROM camery_versioning.adoptions WHERE ${where(key)} ORDER BY to_revision`);
    let state: VersionState;
    try { state = restoreVersionState({head:snapshots.rows[0]?.package,changes:changes.rows.map(r=>r.record),revisions:revisions.rows.map(r=>r.record),adoptions:adoptions.rows.map(r=>r.record)}); }
    catch { throw new VersionPersistenceError('CORRUPT_STATE', 'read head', key.projectId); }
    if (state.head.project.id !== key.projectId || state.head.package_id !== row.package_id || state.head.revision.number !== number(row.head_revision, key.projectId)) throw new VersionPersistenceError('CORRUPT_STATE', 'read head identity', key.projectId);
    return { state, writeVersion: number(row.write_version, key.projectId) };
  }
  async read(input: VersionProjectKey): Promise<StoredVersionState | null> {
    const key = projectKey(input);
    return this.operation(key, 'read', () => this.db.transaction(async tx => {
      const rows = await tx.execute<ProjectRow>(sql`SELECT * FROM camery_versioning.projects WHERE ${where(key)}`);
      return rows.rows[0] ? this.load(tx, key, rows.rows[0]) : null;
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' }));
  }
  /** Trusted read-only composition; the caller owns its transaction and connection. Hold the project row while loading owned history. */
  async readInTransaction(client:PoolClient,input:VersionProjectKey):Promise<StoredVersionState|null>{
    const key=projectKey(input);return this.operation(key,'read in transaction',async()=>{const tx=drizzle(client),rows=await tx.execute<ProjectRow>(sql`SELECT * FROM camery_versioning.projects WHERE ${where(key)} FOR SHARE`);return rows.rows[0]?this.load(tx,key,rows.rows[0]):null;});
  }
  /** Adoption source checks hold the project write lock through the existing owned transaction; no shared-lock upgrade race. */
  async readForUpdateInTransaction(client:PoolClient,input:VersionProjectKey):Promise<StoredVersionState|null>{
    const key=projectKey(input);return this.operation(key,'read for update in transaction',async()=>{const tx=drizzle(client),rows=await tx.execute<ProjectRow>(sql`SELECT * FROM camery_versioning.projects WHERE ${where(key)} FOR UPDATE`);return rows.rows[0]?this.load(tx,key,rows.rows[0]):null;});
  }
  async initialize(input: VersionProjectKey, snapshot: unknown): Promise<StoredVersionState> {
    const key = projectKey(input); const baseline = createVersionState(snapshot);
    if (baseline.head.project.id !== key.projectId) throw new VersionPersistenceError('PROJECT_MISMATCH', 'initialize', key.projectId);
    return this.operation(key, 'initialize', () => this.db.transaction(tx => this.initializeState(tx, key, baseline)));
  }
  /** Trusted installer composition only. The caller owns BEGIN/COMMIT/ROLLBACK and the supplied client. */
  async initializeNewInTransaction(client: PoolClient, input: VersionProjectKey, snapshot: unknown): Promise<StoredVersionState> {
    const key = projectKey(input); const baseline = createVersionState(snapshot);
    if (baseline.head.project.id !== key.projectId) throw new VersionPersistenceError('PROJECT_MISMATCH', 'initialize', key.projectId);
    return this.operation(key, 'initialize new in transaction', () => this.initializeState(drizzle(client), key, baseline, true));
  }
  private async initializeState(tx: Executor, key: Readonly<VersionProjectKey>, baseline: VersionState, requireNew = false): Promise<StoredVersionState> {
      const inserted = await tx.execute(sql`INSERT INTO camery_versioning.projects(tenant_id,project_id,package_id,initial_revision,head_revision)
        VALUES (${key.tenantId},${key.projectId},${baseline.head.package_id},${baseline.head.revision.number},${baseline.head.revision.number}) ON CONFLICT DO NOTHING RETURNING project_id`);
      const selected = await tx.execute<ProjectRow>(sql`SELECT * FROM camery_versioning.projects WHERE ${where(key)} FOR UPDATE`);
      const row = selected.rows[0];
      if (!row) throw new VersionPersistenceError('INITIALIZATION_CONFLICT', 'initialize package identity', key.projectId);
      if (!inserted.rows.length) {
        if (requireNew) throw new VersionPersistenceError('INITIALIZATION_CONFLICT', 'initialize requires new project', key.projectId);
        const initial = await tx.execute<{ package: unknown }>(sql`SELECT package FROM camery_versioning.snapshots WHERE ${where(key)} AND revision=${row.initial_revision}`);
        if (jsonSignature(initial.rows[0]?.package) !== jsonSignature(baseline.head)) throw new VersionPersistenceError('INITIALIZATION_CONFLICT', 'initialize baseline', key.projectId);
        return this.load(tx, key, row);
      }
      await this.snapshot(tx, key, baseline);
      await this.history(tx, key, baseline.revisions, []);
      return { state: baseline, writeVersion: 1 };
  }
  private async snapshot(tx: Executor, key: VersionProjectKey, state: VersionState): Promise<void> {
    await tx.execute(sql`INSERT INTO camery_versioning.snapshots(tenant_id,project_id,revision,package) VALUES (${key.tenantId},${key.projectId},${state.head.revision.number},${json(state.head)})`);
  }
  private async history(tx: Executor, key: VersionProjectKey, revisions: ObjectRevision[], adoptions: AdoptionRecord[]): Promise<void> {
    for (const revision of revisions) await tx.execute(sql`INSERT INTO camery_versioning.object_revisions(tenant_id,project_id,object_id,version,parent_version,snapshot_revision,change_id,record)
      VALUES (${key.tenantId},${key.projectId},${revision.object_id},${revision.version},${revision.parent_version},${revision.snapshot_revision},${revision.change_set_id},${json(revision)})`);
    for (const adoption of adoptions) await tx.execute(sql`INSERT INTO camery_versioning.adoptions(tenant_id,project_id,change_id,from_revision,to_revision,record)
      VALUES (${key.tenantId},${key.projectId},${adoption.change_set_id},${adoption.from_revision},${adoption.to_revision},${json(adoption)})`);
  }
  private async change(key: VersionProjectKey, operation: string, evaluate: (state: VersionState) => ChangeResult, expected?: Readonly<VersionWriteExpectation>, replay?: ReplayCheck): Promise<PersistedChangeResult> {
    return this.operation(key, operation, () => this.db.transaction(tx => this.changeInTransaction(tx, key, operation, evaluate, expected, replay)));
  }
  private async ownedTransaction(key: VersionProjectKey, operation: string, execute: (client: PoolClient, connected: () => void) => Promise<PersistedChangeResult>, receipt?: OwnedReceipt, onRollback?: () => void): Promise<PersistedChangeResult> {
    return this.operation(key, operation, async () => {
      const client = await this.pool.connect(); let destroy = false; let connectionFailed = false; let rolledBack = false;
      // pg-pool removes its idle error handler at checkout. Own this handler until release returns or destroys the client.
      const onClientError = () => { connectionFailed = true; destroy = true; };
      const connected = () => { if (connectionFailed) throw new VersionPersistenceError('DATABASE_ERROR', operation + ' connection', key.projectId); };
      client.on('error', onClientError);
      try {
        // Source guards read after their locks; inherited repeatable-read defaults must not retain an earlier status snapshot.
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED'); connected();
        const result = await execute(client, connected); connected();
        if (receipt) await receipt(client, result);
        connected(); await client.query('COMMIT'); connected(); return result;
      } catch (error) {
        try { await client.query('ROLLBACK'); rolledBack = true; } catch { destroy = true; }
        connected(); throw error;
      } finally {
        try { client.release(destroy); }
        catch {
          // oxlint-disable-next-line eslint/no-unsafe-finally -- Release errors must remain explicit and redact driver connection details.
          throw new VersionPersistenceError('DATABASE_ERROR', operation + ' release', key.projectId);
        } finally {
          client.off('error', onClientError);
          if (rolledBack && !connectionFailed && !destroy) onRollback?.();
        }
      }
    });
  }
  private async changeInTransaction(tx: Executor, key: VersionProjectKey, operation: string, evaluate: (state: VersionState) => ChangeResult, expected?: Readonly<VersionWriteExpectation>, replay?: ReplayCheck): Promise<PersistedChangeResult> {
    const selected = await tx.execute<ProjectRow>(sql`SELECT * FROM camery_versioning.projects WHERE ${where(key)} FOR UPDATE`);
    const row = selected.rows[0];
    if (!row) throw new VersionPersistenceError('PROJECT_NOT_FOUND', operation, key.projectId);
    const before = await this.load(tx, key, row); checkExpectation(before, expected, replay, key, operation); const result = evaluate(before.state);
    if (jsonSignature(result.state) === jsonSignature(before.state)) return { ...result, writeVersion: before.writeVersion };
    const writeVersion = nextVersion(before.writeVersion);
    const oldChanges = new Map(before.state.changes.map(c => [c.request.id, c]));
    for (const change of result.state.changes) {
      const previous = oldChanges.get(change.request.id);
      if (previous && jsonSignature(previous) === jsonSignature(change)) continue;
      const saved = await tx.execute(sql`INSERT INTO camery_versioning.changes(tenant_id,project_id,change_id,status,record)
        VALUES (${key.tenantId},${key.projectId},${change.request.id},${change.status},${json(change)}) ON CONFLICT (tenant_id,project_id,change_id)
        DO UPDATE SET status=excluded.status,record=excluded.record WHERE camery_versioning.changes.record->'request'=excluded.record->'request' RETURNING change_id`);
      if (!saved.rows.length) throw new VersionPersistenceError('PERSISTENCE_CONFLICT', operation, key.projectId);
    }
    if (result.state.head.revision.number !== before.state.head.revision.number) await this.snapshot(tx, key, result.state);
    await this.history(tx, key, result.state.revisions.slice(before.state.revisions.length), result.state.adoptions.slice(before.state.adoptions.length));
    const updated = await tx.execute(sql`UPDATE camery_versioning.projects SET head_revision=${result.state.head.revision.number},write_version=${writeVersion}
      WHERE ${where(key)} AND write_version=${before.writeVersion} AND head_revision=${before.state.head.revision.number} RETURNING write_version`);
    if (!updated.rows.length) throw new VersionPersistenceError('PERSISTENCE_CONFLICT', operation, key.projectId);
    return { ...result, writeVersion };
  }
  async submit(input: VersionProjectKey, request: unknown, options: PersistedSubmitOptions = {}): Promise<PersistedChangeResult> {
    const key = projectKey(input); const expected = captureExpectation(options, key); const signature = jsonSignature(request); const detached: unknown = JSON.parse(signature); const newId = options.newId;
    return this.change(key, 'submit', state => submitChangeSet(state, detached, newId ? { newId } : {}), expected, state => state.changes.some(change => jsonSignature(change.request) === signature));
  }
  async submitWithReceipt(input: VersionProjectKey, request: unknown, options: PersistedSubmitOptions, receipt: VersionTransactionReceipt): Promise<PersistedChangeResult> {
    const key = projectKey(input); const writeReceipt = captureReceipt(receipt, key, 'submit receipt'); const expected = captureExpectation(options, key);
    const signature = jsonSignature(request); const detached: unknown = JSON.parse(signature); const newId = options.newId;
    const context: VersionTransactionContext = Object.freeze({ ...transactionEnvelope(key, expected), operation: 'submit', requestSignature: signature });
    return this.ownedTransaction(key, 'submit receipt', client => this.changeInTransaction(drizzle(client), key, 'submit receipt', state => submitChangeSet(state, detached, newId ? { newId } : {}), expected, state => state.changes.some(change => jsonSignature(change.request) === signature)), (client, result) => writeReceipt(client, result, context));
  }
  async adopt(input: VersionProjectKey, changeId: string, options: PersistedAdoptOptions): Promise<PersistedChangeResult> {
    const key = projectKey(input); const expected = captureExpectation(options, key); const bound = authority(key, options);
    if (!StableId.safeParse(changeId).success) throw new VersionPersistenceError('INVALID_CHANGE_ID', 'adopt', key.projectId);
    return this.change(key, 'adopt', state => adoptChangeSet(state, changeId, bound), expected, state => state.changes.some(change => change.request.id === changeId && change.status === 'adopted'));
  }
  /** Source locks and formal writes share one connection; losing either side rolls back the whole adoption. */
  async adoptGuarded(input: VersionProjectKey, changeId: string, options: PersistedAdoptOptions, guard: VersionAdoptionGuard, receipt?: VersionTransactionReceipt): Promise<PersistedChangeResult> {
    const key = projectKey(input); const expected = captureExpectation(options, key); const bound = authority(key, options); const checkSource = guard;
    const writeReceipt = receipt === undefined ? undefined : captureReceipt(receipt, key, 'guarded adopt receipt');
    const envelope = transactionEnvelope(key, expected);
    if (!StableId.safeParse(changeId).success) throw new VersionPersistenceError('INVALID_CHANGE_ID', 'guarded adopt', key.projectId);
    if (typeof checkSource !== 'function') throw new VersionPersistenceError('INVALID_GUARD', 'guarded adopt', key.projectId);
    let sourceRefusal: VersionPersistenceError | undefined;
    const attempt = (onlyAdopted?: VersionPersistenceError) => {
      let refused: VersionPersistenceError | undefined;
      let context: VersionTransactionContext | undefined;
      const persistReceipt: OwnedReceipt | undefined = writeReceipt ? async (client, result) => {
        if (!context) throw new VersionPersistenceError('RECEIPT_CONTEXT_MISSING', 'guarded adopt receipt', key.projectId);
        await writeReceipt(client, result, context);
      } : undefined;
      return this.ownedTransaction(key, 'guarded adopt', async (client, connected) => {
        // An adopted decision is irreversible. An ACK retry needs current authorization, not a new source-freshness decision.
        // This read takes no row lock: source brief/run locks must precede the version project lock below.
        const existing = await client.query<{status:string}>('SELECT status FROM camery_versioning.changes WHERE tenant_id=$1 AND project_id=$2 AND change_id=$3', [key.tenantId,key.projectId,changeId]);
        connected();
        if (existing.rows.length > 1) throw new VersionPersistenceError('CORRUPT_STATE', 'read adoption status', key.projectId);
        // After a source refusal, a second transaction may only recover an irreversible decision; it must never repeat the guard or adopt a live candidate.
        if (onlyAdopted && existing.rows[0]?.status !== 'adopted') throw onlyAdopted;
        if (existing.rows[0]?.status !== 'adopted') {
          try { await checkSource(client); }
          catch (error) { if (error instanceof VersionPersistenceError && /^ADOPTION_SOURCE_[A-Z_]+$/.test(error.code)) refused = error; throw error; }
        }
        connected();
        return this.changeInTransaction(drizzle(client), key, 'guarded adopt', state => {
          // The early status peek cannot prove a replay: another adoption may commit before this project row is locked.
          context = Object.freeze({ ...envelope, operation: 'adopt', changeId, actor: bound.actor, scope: bound.scope, at: bound.at, replayed: state.changes.some(change => change.request.id === changeId && change.status === 'adopted') });
          return adoptChangeSet(state, changeId, bound);
        }, expected, state => state.changes.some(change => change.request.id === changeId && change.status === 'adopted'));
      }, persistReceipt, () => { if (!onlyAdopted && refused) sourceRefusal = refused; });
    };
    try { return await attempt(); }
    catch (error) {
      if (!sourceRefusal || error !== sourceRefusal) throw error;
      // The entire source transaction has ended. A bounded authoritative lookup can now recover a concurrent adoption without reversing lock order.
      return attempt(sourceRefusal);
    }
  }
  async reject(input: VersionProjectKey, changeId: string, options: PersistedAdoptOptions, reason: string): Promise<PersistedChangeResult> {
    const key = projectKey(input); const expected = captureExpectation(options, key); const bound = authority(key, options);
    if (!StableId.safeParse(changeId).success || typeof reason !== 'string') throw new VersionPersistenceError('INVALID_CHANGE_ID', 'reject', key.projectId);
    return this.change(key, 'reject', state => rejectChangeSet(state, changeId, bound, reason), expected);
  }
  async rejectWithReceipt(input: VersionProjectKey, changeId: string, options: PersistedAdoptOptions, reason: string, receipt: VersionTransactionReceipt): Promise<PersistedChangeResult> {
    const key = projectKey(input); const writeReceipt = captureReceipt(receipt, key, 'reject receipt'); const expected = captureExpectation(options, key); const bound = authority(key, options);
    if (!StableId.safeParse(changeId).success || typeof reason !== 'string') throw new VersionPersistenceError('INVALID_CHANGE_ID', 'reject receipt', key.projectId);
    const context: VersionTransactionContext = Object.freeze({ ...transactionEnvelope(key, expected), operation: 'reject', changeId, actor: bound.actor, scope: bound.scope, at: bound.at, reason });
    return this.ownedTransaction(key, 'reject receipt', client => this.changeInTransaction(drizzle(client), key, 'reject receipt', state => rejectChangeSet(state, changeId, bound, reason), expected), (client, result) => writeReceipt(client, result, context));
  }
}
