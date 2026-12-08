import type {TrendSignalInput,TrendIntakeReceipt} from '@camery/ir/trend-intake';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {z} from 'zod';

/** Supplied by a trusted host resolver, never taken from a batch body. Credential handling is a separate integration. */
export interface CollectorContext{readonly tenantId:string;readonly collectorId:string;readonly allowedPlatforms:readonly string[]}
export const CollectorContextSchema=z.strictObject({tenantId:IntakeIdSchema,collectorId:IntakeIdSchema,allowedPlatforms:z.array(IntakeIdSchema).max(128)});
export interface IntakeScope{tenantId:string;collectorId:string}
export interface IntakeKey{digest:string;text:string}
export interface NormalizedTrendSignal extends TrendSignalInput{externalId:string|null;publishedAt:string|null;rank:NonNullable<TrendSignalInput['rank']>|null;canonicalUrl:string}
export interface StoredTrendSignal{tenantId:string;collectorId:string;signalId:string;itemId:string;signalDigest:string;batchKey:string;receivedAt:string;record:NormalizedTrendSignal;raw:unknown}
export interface StoredIntakeBatch{requestHash:string;receipt:TrendIntakeReceipt}
export interface IntakeTransaction{
  findBatch(idempotencyKey:string):Promise<StoredIntakeBatch|null>;
  findKeys(keys:readonly IntakeKey[]):Promise<readonly {key:IntakeKey;itemId:string}[]>;
  findSignal(signalId:string):Promise<{signalDigest:string;itemId:string}|null>;
  putItem(itemId:string,createdAt:string):Promise<void>;
  putKeys(keys:readonly IntakeKey[],itemId:string):Promise<void>;
  putSignal(signal:StoredTrendSignal):Promise<void>;
  putBatch(receipt:TrendIntakeReceipt):Promise<void>;
}
export interface IntakeRepository{transaction<T>(scope:IntakeScope,dryRun:boolean,run:(transaction:IntakeTransaction)=>Promise<T>):Promise<T>}
export class IntakeError extends Error{
  override readonly name='IntakeError';
  constructor(readonly code:'INVALID_INPUT'|'INPUT_LIMIT'|'INVALID_FILE'|'COLLECTOR_MISMATCH'|'IDEMPOTENCY_CONFLICT'|'STORAGE_FAILED',readonly operation:string){super(`Trend intake ${operation} failed (${code})`);}
}
