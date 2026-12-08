import type {Pool} from 'pg';
import {IntakeIdSchema,TrendSignalInputSchema} from '@camery/ir/trend-intake';
import {TrendDataSignalIdSchema,TrendDataItemIdSchema} from '@camery/ir/trend-data';
import type {StoredTrendSignal} from '../intake/contracts.js';
import {intakeSnapshot,intakeDigest,normalizeTrendUrl} from '../intake/data.js';
import {TrendsError} from './contracts.js';
import {trendInstant} from './data.js';
import {trendTransaction} from './transaction.js';

type Row={tenant_id:string;signal_id:string;item_id:string;collector_id:string;idempotency_key:string;signal_digest:string;received_at:string;record:unknown;raw_record:unknown;record_digest:string};
function invalid():never{throw new TrendsError('STORAGE_FAILED','stored observation binding');}

/** Exact immutable observation reads only. The application first proves membership in an authorized stored digest. */
export class PostgresTrendObservationReader{
  constructor(private readonly pool:Pool){}
  async readObservation(tenantId:string,signalId:string):Promise<StoredTrendSignal|null>{
    if(!IntakeIdSchema.safeParse(tenantId).success||!TrendDataSignalIdSchema.safeParse(signalId).success)throw new TrendsError('INVALID_INPUT','observation address');
    return trendTransaction(this.pool,'read original observation',true,null,async client=>{
      const result=await client.query<Row>('SELECT tenant_id,signal_id,item_id,collector_id,idempotency_key,signal_digest,pg_catalog.to_char(received_at AT TIME ZONE \'UTC\',\'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') AS received_at,record,raw_record,record_digest FROM camery_trends.signals WHERE tenant_id=$1 AND signal_id=$2',[tenantId,signalId]);
      if(!result.rows.length)return null;if(result.rows.length!==1)invalid();const row=result.rows[0]!;
      const captured=intakeSnapshot(row.record);if(captured===null||typeof captured!=='object'||Array.isArray(captured))invalid();
      const {canonicalUrl,...input}=captured as Record<string,unknown>,parsed=TrendSignalInputSchema.safeParse(input);
      if(!parsed.success||typeof canonicalUrl!=='string'||canonicalUrl!==normalizeTrendUrl(parsed.data.url)||row.tenant_id!==tenantId||row.signal_id!==signalId||signalId!==`signal_${row.signal_digest}`||!TrendDataItemIdSchema.safeParse(row.item_id).success||!IntakeIdSchema.safeParse(row.collector_id).success||typeof row.idempotency_key!=='string'||row.idempotency_key.length===0)invalid();
      const record={...parsed.data,externalId:parsed.data.externalId??null,publishedAt:parsed.data.publishedAt??null,rank:parsed.data.rank??null,canonicalUrl};
      const observation:StoredTrendSignal={tenantId,collectorId:row.collector_id,signalId,itemId:row.item_id,signalDigest:row.signal_digest,batchKey:row.idempotency_key,receivedAt:trendInstant(row.received_at),record,raw:intakeSnapshot(row.raw_record)};
      if(intakeDigest(observation)!==row.record_digest)invalid();return observation;
    });
  }
}
