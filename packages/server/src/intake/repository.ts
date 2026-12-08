import type {Pool} from 'pg';
import {TrendIntakeReceiptSchema} from '@camery/ir/trend-intake';
import {IntakeError} from './contracts.js';
import type {IntakeKey,IntakeRepository,IntakeScope,IntakeTransaction,StoredTrendSignal} from './contracts.js';
import {intakeDigest,intakeSnapshot} from './data.js';
import {intakeTransaction} from './transaction.js';

/** Append-only batches, exact aliases and observations. No credential provisioning or source-URL fetching. */
export class PostgresIntakeRepository implements IntakeRepository{
  constructor(private readonly pool:Pool){}
  transaction<T>(scope:IntakeScope,dryRun:boolean,run:(transaction:IntakeTransaction)=>Promise<T>):Promise<T>{
    return intakeTransaction(this.pool,'receive batch',dryRun,dryRun?null:`camery-trend-intake:${scope.tenantId}`,async client=>{
      const write=()=>{if(dryRun)throw new IntakeError('STORAGE_FAILED','write attempted during dry_run');};
      const findKeys=async(keys:readonly IntakeKey[])=>{
        const result=await client.query<{key_digest:string;key_text:string;item_id:string}>('SELECT key_digest,key_text,item_id FROM camery_trends.item_keys WHERE tenant_id=$1 AND key_digest=ANY($2::text[])',[scope.tenantId,keys.map(key=>key.digest)]);
        return result.rows.map(row=>({key:{digest:row.key_digest,text:row.key_text},itemId:row.item_id}));
      };
      return run({
        async findBatch(idempotencyKey){
          const result=await client.query<{request_hash:string;record:unknown;record_digest:string}>('SELECT request_hash,record,record_digest FROM camery_intake.batches WHERE tenant_id=$1 AND collector_id=$2 AND idempotency_key=$3',[scope.tenantId,scope.collectorId,idempotencyKey]);
          if(!result.rows.length)return null;if(result.rows.length!==1)throw new IntakeError('STORAGE_FAILED','stored batch cardinality');const row=result.rows[0]!,parsed=TrendIntakeReceiptSchema.safeParse(intakeSnapshot(row.record));
          if(!parsed.success||parsed.data.tenantId!==scope.tenantId||parsed.data.collectorId!==scope.collectorId||parsed.data.idempotencyKey!==idempotencyKey||parsed.data.requestHash!==row.request_hash||parsed.data.dryRun||parsed.data.replayed||intakeDigest(parsed.data)!==row.record_digest)throw new IntakeError('STORAGE_FAILED','stored batch binding');
          return {requestHash:row.request_hash,receipt:parsed.data};
        },
        findKeys,
        async findSignal(signalId){const result=await client.query<{signal_digest:string;item_id:string}>('SELECT signal_digest,item_id FROM camery_trends.signals WHERE tenant_id=$1 AND signal_id=$2',[scope.tenantId,signalId]);if(!result.rows.length)return null;if(result.rows.length!==1||signalId!==`signal_${result.rows[0]!.signal_digest}`)throw new IntakeError('STORAGE_FAILED','stored observation binding');return {signalDigest:result.rows[0]!.signal_digest,itemId:result.rows[0]!.item_id};},
        async putItem(itemId,createdAt){write();await client.query('INSERT INTO camery_trends.items(tenant_id,item_id,created_at) VALUES($1,$2,$3::timestamptz)',[scope.tenantId,itemId,createdAt]);},
        async putKeys(keys,itemId){
          write();for(const key of keys){await client.query('INSERT INTO camery_trends.item_keys(tenant_id,key_digest,key_text,item_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[scope.tenantId,key.digest,key.text,itemId]);}
          const stored=await findKeys(keys);if(stored.length!==keys.length||stored.some(entry=>entry.itemId!==itemId||entry.key.text!==keys.find(key=>key.digest===entry.key.digest)?.text))throw new IntakeError('STORAGE_FAILED','exact item alias');
        },
        async putSignal(signal:StoredTrendSignal){
          write();if(signal.tenantId!==scope.tenantId||signal.collectorId!==scope.collectorId)throw new IntakeError('STORAGE_FAILED','observation scope');
          await client.query('INSERT INTO camery_trends.signals(tenant_id,signal_id,item_id,collector_id,idempotency_key,signal_digest,collected_at,received_at,record,raw_record,record_digest) VALUES($1,$2,$3,$4,$5,$6,$7::timestamptz,$8::timestamptz,$9::jsonb,$10::jsonb,$11)',[scope.tenantId,signal.signalId,signal.itemId,scope.collectorId,signal.batchKey,signal.signalDigest,new Date(signal.record.collectedAt).toISOString(),signal.receivedAt,JSON.stringify(signal.record),JSON.stringify(signal.raw),intakeDigest(signal)]);
        },
        async putBatch(receipt){
          write();if(receipt.tenantId!==scope.tenantId||receipt.collectorId!==scope.collectorId||receipt.dryRun||receipt.replayed)throw new IntakeError('STORAGE_FAILED','batch receipt scope');
          await client.query('INSERT INTO camery_intake.batches(tenant_id,collector_id,idempotency_key,request_hash,record,record_digest,received_at) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7::timestamptz)',[scope.tenantId,scope.collectorId,receipt.idempotencyKey,receipt.requestHash,JSON.stringify(receipt),intakeDigest(receipt),receipt.receivedAt]);
        },
      });
    });
  }
}
