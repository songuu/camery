import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { ProjectApplicationError } from './projects/intent-contracts.js';

const MIGRATIONS = ['0001-episode-handoff.sql'] as const;

/** Explicit installer entry for episode approval and delivery receipts. */
export async function migrateEpisodeHandoff(pool: Pool): Promise<void> {
  const migrations: Array<{ sql: string; checksum: string }> = [];
  for (const file of MIGRATIONS) {
    let sql: string;
    try {
      sql = await readFile(new URL('./episode-handoff-migrations/' + file, import.meta.url), 'utf8');
    } catch {
      throw new ProjectApplicationError('STORAGE_FAILED', 'read episode handoff migration');
    }
    if (sql.includes('\r')) {
      throw new ProjectApplicationError('STORAGE_FAILED', 'episode handoff migration line endings');
    }
    migrations.push({ sql, checksum: createHash('sha256').update(sql).digest('hex') });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query(
      'SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, 0::pg_catalog.int8))',
      ['camery-episode-handoff-schema/v1'],
    );
    await client.query('CREATE SCHEMA IF NOT EXISTS camery_episode_handoff');
    await client.query(
      'CREATE TABLE IF NOT EXISTS camery_episode_handoff.migrations(version integer PRIMARY KEY, checksum text NOT NULL)',
    );
    const applied = await client.query<{ version: number; checksum: string }>(
      'SELECT version, checksum FROM camery_episode_handoff.migrations ORDER BY version',
    );
    if (
      applied.rows.length > migrations.length ||
      applied.rows.some((row, index) => row.version !== index + 1 || row.checksum !== migrations[index]?.checksum)
    ) {
      throw new ProjectApplicationError('STORAGE_FAILED', 'episode handoff migration checksum');
    }
    for (let index = applied.rows.length; index < migrations.length; index++) {
      const migration = migrations[index]!;
      await client.query(migration.sql);
      await client.query('INSERT INTO camery_episode_handoff.migrations(version, checksum) VALUES($1, $2)', [
        index + 1,
        migration.checksum,
      ]);
    }
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* Preserve original failure after rollback attempt. */
    }
    if (error instanceof ProjectApplicationError) throw error;
    throw new ProjectApplicationError('STORAGE_FAILED', 'episode handoff migration');
  } finally {
    client.release();
  }
}
