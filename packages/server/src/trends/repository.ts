import type {Pool,PoolClient} from 'pg';
import {TrendDigestSchema} from '@camery/ir/trends';
import type {TrendDigest,TrendDigestConfig} from '@camery/ir/trends';
import {IntakeIdSchema,TrendSignalInputSchema} from '@camery/ir/trend-intake';
import {intakeDigest,normalizeTrendUrl} from '../intake/data.js';
import {TREND_SOURCE_BYTES,TREND_SOURCE_LIMIT,TrendsError} from './contracts.js';
import type {DigestPublication,TrendDigestStore,TrendInboxCursor,TrendInboxPage,TrendDifferentiationBatch} from './contracts.js';
import {buildTrendDigest,TrendRuleError} from './engine.js';
import type {TrendBatchSummary,TrendObservation} from './engine.js';
import {digestIdentity,trendConfig,trendDigest,trendInstant,trendSnapshot,trendTenant} from './data.js';
import {digestDueAt,trendDate,trendDayWindow} from './time.js';
import {trendTransaction} from './transaction.js';
import {analyzeTrendDifferentiation,TrendDifferentiationSegmentSchema} from './differentiation.js';
import type {TrendDifferentiationResult,TrendDifferentiationSegment} from './differentiation.js';
import {projectTrendCollectorStatus} from './collector-status.js';
import {TREND_HEALTH_SNAPSHOT_BYTES,TrendHealthSnapshotSchema} from '@camery/ir/trend-health';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {projectTrendSourceFreshness} from './source-freshness.js';

type ScheduleRow={config_hash:string;config:unknown;first_date:string;enabled:boolean};
type DigestRow={digest_id:string;record:unknown;record_digest:string;config_hash:string;config_version:string;digest_date:string};
const HASH=/^[a-f0-9]{64}$(?![\s\S])/;
const DIGEST_ID=/^digest_[a-f0-9]{64}$(?![\s\S])/;
// All arguments are fixed column names below; PostgreSQL's plain timestamptz::text depends on the connection's time zone.
const utc=(column:string)=>`pg_catalog.to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
function configVersion(value:string){if(!IntakeIdSchema.safeParse(value).success)throw new TrendsError('INVALID_INPUT','configuration version');return value;}
function digestId(value:string){if(typeof value!=='string'||!DIGEST_ID.test(value))throw new TrendsError('INVALID_INPUT','digest ID');return value;}
function storedDigest(row:DigestRow,tenantId:string):TrendDigest{
  const result=TrendDigestSchema.safeParse(trendSnapshot(row.record));
  if(!result.success||result.data.tenantId!==tenantId||result.data.digestId!==row.digest_id||result.data.date!==row.digest_date||result.data.configVersion!==row.config_version||result.data.configHash!==row.config_hash||trendDigest(result.data)!==row.record_digest||digestIdentity(tenantId,row.digest_date,row.config_version)!==row.digest_id)throw new TrendsError('STORAGE_FAILED','digest record binding');
  return result.data;
}
async function schedule(client:PoolClient,tenantId:string,version:string,hash:string,lock=false):Promise<ScheduleRow>{
  const result=await client.query<ScheduleRow>(`SELECT config_hash,config,first_date::text,enabled FROM camery_trends.digest_schedules WHERE tenant_id=$1 AND config_version=$2${lock?' FOR UPDATE':''}`,[tenantId,version]);
  const row=result.rows[0];if(!row)throw new TrendsError('SCHEDULE_NOT_FOUND','digest schedule');
  if(row.config_hash!==hash)throw new TrendsError('CONFIG_CONFLICT','digest schedule');
  const config=trendConfig(row.config);if(config.version!==version||trendDigest(config)!==hash)throw new TrendsError('STORAGE_FAILED','schedule record binding');
  return row;
}
// Include older latest observations so a tenant with only old data receives an explicit stale-data notice.
const sourceCte=(health:boolean)=>{
  const olderKey=health?"collector_id,item_id,(record->>'platform'),(record->'rank'->>'list'),(record->'rank'->>'period'),(record->'rank'->>'scope')":'item_id';
  return `WITH eligible AS MATERIALIZED (
  SELECT s.* FROM camery_trends.signals s WHERE s.tenant_id=$1 AND s.received_at<$2::timestamptz AND s.collected_at<$2::timestamptz
  AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements($4::jsonb) c WHERE c.value->>'collectorId'=s.collector_id AND (c.value->'platforms') ? (s.record->>'platform'))
), older AS (
  SELECT DISTINCT ON (${olderKey}) signal_id FROM eligible WHERE collected_at<$3::timestamptz ORDER BY ${olderKey},collected_at DESC,pg_catalog.split_part(pg_catalog.split_part(record->>'collectedAt','.',2),'Z',1) DESC,received_at DESC,signal_id DESC
), selected AS (
  SELECT * FROM eligible WHERE collected_at>=$3::timestamptz ${health?'OR received_at>=$5::timestamptz ':''}OR signal_id IN (SELECT signal_id FROM older)
)`;};
async function observations(client:PoolClient,tenantId:string,end:string,floor:string,collectors:TrendDigestConfig['collectors'],healthWindowStart?:string):Promise<TrendObservation[]>{
  // Health retains every comparable group's older latest and every recent receipt, including delayed old collections.
  const SOURCE_CTE=sourceCte(healthWindowStart!==undefined);
  const args=[tenantId,end,floor,JSON.stringify(collectors.map(collector=>({collectorId:collector.collectorId,platforms:collector.platforms}))),...(healthWindowStart===undefined?[]:[healthWindowStart])];
  const capacity=await client.query<{count:string;bytes:string|null}>(`${SOURCE_CTE} SELECT count(*)::text AS count,sum(pg_catalog.octet_length(record::text)+pg_catalog.octet_length(raw_record::text))::text AS bytes FROM selected`,args);
  const totals=capacity.rows[0];if(!totals||Number(totals.count)>TREND_SOURCE_LIMIT||Number(totals.bytes??'0')>TREND_SOURCE_BYTES)throw new TrendsError('SOURCE_LIMIT','digest observation capacity');
  const result=await client.query<{signal_id:string;item_id:string;collector_id:string;idempotency_key:string;signal_digest:string;received_at:string;record:unknown;raw_record:unknown;record_digest:string}>(`${SOURCE_CTE} SELECT signal_id,item_id,collector_id,idempotency_key,signal_digest,${utc('received_at')} AS received_at,record,raw_record,record_digest FROM selected ORDER BY collected_at,signal_id`,args);
  return result.rows.map(row=>{
    const receivedAt=trendInstant(row.received_at),captured=trendSnapshot(row.record);
    if(!captured||typeof captured!=='object'||Array.isArray(captured))throw new TrendsError('STORAGE_FAILED','observation record');
    const {canonicalUrl,...input}=captured as Record<string,unknown>,parsed=TrendSignalInputSchema.safeParse(input);
    if(!parsed.success||typeof canonicalUrl!=='string'||canonicalUrl!==normalizeTrendUrl(parsed.data.url)||row.signal_id!==`signal_${row.signal_digest}`||!/^item_[a-f0-9]{64}$(?![\s\S])/.test(row.item_id))throw new TrendsError('STORAGE_FAILED','observation fields');
    const record={...parsed.data,externalId:parsed.data.externalId??null,publishedAt:parsed.data.publishedAt??null,rank:parsed.data.rank??null,canonicalUrl};
    const original={tenantId,collectorId:row.collector_id,signalId:row.signal_id,itemId:row.item_id,signalDigest:row.signal_digest,batchKey:row.idempotency_key,receivedAt,record,raw:trendSnapshot(row.raw_record)};
    if(intakeDigest(original)!==row.record_digest)throw new TrendsError('STORAGE_FAILED','observation digest');
    return {signalId:row.signal_id,itemId:row.item_id,collectorId:row.collector_id,receivedAt,record};
  });
}
async function batchSummaries(client:PoolClient,tenantId:string,start:string,end:string,collectors:string[]):Promise<TrendBatchSummary[]>{
  const cte=`WITH latest AS (SELECT DISTINCT ON (collector_id) tenant_id,collector_id,idempotency_key FROM camery_intake.batches WHERE tenant_id=$1 AND received_at<$3::timestamptz AND collector_id=ANY($4::text[]) ORDER BY collector_id,received_at DESC,idempotency_key DESC), selected AS (SELECT b.* FROM camery_intake.batches b WHERE b.tenant_id=$1 AND b.collector_id=ANY($4::text[]) AND b.received_at<$3::timestamptz AND (b.received_at>=$2::timestamptz OR EXISTS (SELECT 1 FROM latest l WHERE l.collector_id=b.collector_id AND l.idempotency_key=b.idempotency_key)))`;
  const args=[tenantId,start,end,collectors],size=await client.query<{count:string}>(`${cte} SELECT count(*)::text AS count FROM selected`,args);
  if(Number(size.rows[0]?.count??'0')>TREND_SOURCE_LIMIT)throw new TrendsError('SOURCE_LIMIT','digest batch capacity');
  const rows=await client.query<{collector_id:string;received_at:string;counts:unknown}>(`${cte} SELECT collector_id,${utc('received_at')} AS received_at,record->'counts' AS counts FROM selected ORDER BY selected.received_at,collector_id,idempotency_key`,args);
  return rows.rows.map(row=>{
    const counts=trendSnapshot(row.counts) as Record<string,unknown>|null;
    if(!counts||(['accepted','duplicate','rejected'] as const).some(key=>typeof counts[key]!=='number'||!Number.isInteger(counts[key])||Number(counts[key])<0||Number(counts[key])>500))throw new TrendsError('STORAGE_FAILED','batch summary');
    return {collectorId:row.collector_id,receivedAt:trendInstant(row.received_at),accepted:counts['accepted'] as number,duplicate:counts['duplicate'] as number,rejected:counts['rejected'] as number};
  });
}

/** Appends each daily report and its producer-inbox delivery atomically. Replays return the original report. */
export class PostgresTrendDigestStore implements TrendDigestStore{
  constructor(private readonly pool:Pool){}
  async readConfiguration(suppliedTenant:string,version:string){
    const tenantId=trendTenant(suppliedTenant);configVersion(version);
    return trendTransaction(this.pool,'read trend review configuration',true,null,async client=>{
      const rows=await client.query<{config:unknown;config_hash:string}>('SELECT config,config_hash FROM camery_trends.digest_schedules WHERE tenant_id=$1 AND config_version=$2',[tenantId,version]),row=rows.rows[0];
      if(!row)throw new TrendsError('SCHEDULE_NOT_FOUND','trend review configuration');
      const config=trendConfig(row.config);if(config.version!==version||trendDigest(config)!==row.config_hash)throw new TrendsError('STORAGE_FAILED','trend review configuration binding');
      return Object.freeze({tenantId,configVersion:version,configHash:row.config_hash});
    });
  }
  async listConfigurations(suppliedTenant:string,after?:string){
    const tenantId=trendTenant(suppliedTenant);if(after!==undefined)configVersion(after);
    return trendTransaction(this.pool,'list trend review configurations',true,null,async client=>{
      const rows=await client.query<{config_version:string;config_hash:string;config:unknown;enabled:boolean}>('SELECT config_version,config_hash,config,enabled FROM camery_trends.digest_schedules WHERE tenant_id=$1 AND config_version COLLATE "C">$2::text COLLATE "C" ORDER BY config_version COLLATE "C" LIMIT 21',[tenantId,after??'']);
      const values=rows.rows.map(row=>{const config=trendConfig(row.config);if(config.version!==row.config_version||trendDigest(config)!==row.config_hash||typeof row.enabled!=='boolean')throw new TrendsError('STORAGE_FAILED','trend configuration catalog binding');return {version:config.version,configHash:row.config_hash,timeZone:config.timeZone,collectorCount:config.collectors.length,scheduleEnabled:row.enabled};});
      const items=values.slice(0,20);return Object.freeze({items:Object.freeze(items),next:values.length>20?items.at(-1)!.version:null});
    });
  }
  async startSchedule(suppliedTenant:string,input:TrendDigestConfig,firstDate:string,createdAt:string):Promise<void>{
    const tenantId=trendTenant(suppliedTenant),config=trendConfig(input),hash=trendDigest(config),date=trendDate(firstDate),at=trendInstant(createdAt);trendDayWindow(date,config.timeZone);
    await trendTransaction(this.pool,'start digest schedule',false,`camery-trend-intake:${tenantId}`,async client=>{
      await client.query('INSERT INTO camery_trends.digest_schedules(tenant_id,config_version,config_hash,config,first_date,enabled,created_at) VALUES($1,$2,$3,$4::jsonb,$5::date,true,$6::timestamptz) ON CONFLICT DO NOTHING',[tenantId,config.version,hash,JSON.stringify(config),date,at]);
      const existing=await schedule(client,tenantId,config.version,hash,true);
      if(existing.first_date!==date)throw new TrendsError('CONFIG_CONFLICT','first digest date');
      // Disabled versions stay stopped: starting a new chain requires a new explicit configuration version.
      if(!existing.enabled)throw new TrendsError('CONFIG_CONFLICT','stopped digest schedule');
    });
  }
  async readCollectorHealth(suppliedTenant:string,version:string,asOf:string){
    const tenantId=trendTenant(suppliedTenant),end=trendInstant(asOf);configVersion(version);
    return trendTransaction(this.pool,'read collector health',true,null,async client=>{
      const rows=await client.query<{config:unknown;config_hash:string;enabled:boolean}>('SELECT config,config_hash,enabled FROM camery_trends.digest_schedules WHERE tenant_id=$1 AND config_version=$2',[tenantId,version]),row=rows.rows[0];
      if(!row)throw new TrendsError('SCHEDULE_NOT_FOUND','collector health configuration');const config=trendConfig(row.config);
      if(config.version!==version||trendDigest(config)!==row.config_hash||typeof row.enabled!=='boolean')throw new TrendsError('STORAGE_FAILED','collector health configuration binding');
      const start=new Date(Date.parse(end)-86400000).toISOString(),floor=new Date(Date.parse(end)-(config.staleAfterDays+7)*86400000).toISOString(),source=await observations(client,tenantId,end,floor,config.collectors,start),batches=await batchSummaries(client,tenantId,start,end,config.collectors.map(collector=>collector.collectorId));
      const status=projectTrendCollectorStatus(config,start,end,source,batches,'最近 24 小时'),freshness=projectTrendSourceFreshness(config,start,end,source);
      let captured:unknown;try{captured=snapshotJson({tenantId,configVersion:version,configHash:row.config_hash,timeZone:config.timeZone,scheduleEnabled:row.enabled,asOf:end,windowStart:start,inactiveAfterDays:config.inactiveAfterDays,observationCount:source.length,freshness,...status},TREND_HEALTH_SNAPSHOT_BYTES);}catch(error){throw new TrendsError(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'SOURCE_LIMIT':'STORAGE_FAILED','collector health snapshot capture');}
      const result=TrendHealthSnapshotSchema.safeParse(captured);if(!result.success)throw new TrendsError('STORAGE_FAILED','collector health snapshot binding');return result.data;
    });
  }
  async stopSchedule(suppliedTenant:string,version:string):Promise<void>{
    const tenantId=trendTenant(suppliedTenant);configVersion(version);
    await trendTransaction(this.pool,'stop digest schedule',false,`camery-trend-intake:${tenantId}`,async client=>{const result=await client.query('UPDATE camery_trends.digest_schedules SET enabled=false WHERE tenant_id=$1 AND config_version=$2 RETURNING config_version',[tenantId,version]);if(!result.rows.length)throw new TrendsError('SCHEDULE_NOT_FOUND','stop digest schedule');});
  }
  async isScheduleEnabled(suppliedTenant:string,version:string,hash:string):Promise<boolean>{
    const tenantId=trendTenant(suppliedTenant);configVersion(version);if(!HASH.test(hash))throw new TrendsError('INVALID_INPUT','configuration hash');
    return trendTransaction(this.pool,'read digest schedule',true,null,async client=>(await schedule(client,tenantId,version,hash)).enabled);
  }
  async publish(suppliedTenant:string,input:TrendDigestConfig,date:string,generatedAt:string):Promise<DigestPublication>{
    const tenantId=trendTenant(suppliedTenant),config=trendConfig(input),hash=trendDigest(config),at=trendInstant(generatedAt),day=trendDate(date),id=digestIdentity(tenantId,day,config.version),window=trendDayWindow(day,config.timeZone);
    if(Date.parse(at)<digestDueAt(day,config).getTime())throw new TrendsError('INVALID_INPUT','digest not due');
    return trendTransaction(this.pool,'publish daily digest',false,`camery-trend-intake:${tenantId}`,async client=>{
      const current=await schedule(client,tenantId,config.version,hash,true);
      if(!current.enabled)return {kind:'disabled'};
      if(day<current.first_date)throw new TrendsError('INVALID_INPUT','digest precedes schedule');
      const previous=await client.query<DigestRow>('SELECT digest_id,record,record_digest,config_hash,config_version,digest_date::text FROM camery_trends.digests WHERE tenant_id=$1 AND digest_id=$2',[tenantId,id]);
      if(previous.rows[0])return {kind:'replayed',digest:storedDigest(previous.rows[0],tenantId)};
      const floor=new Date(Date.parse(window.windowEnd)-(config.staleAfterDays+7)*86_400_000).toISOString(),source=await observations(client,tenantId,window.windowEnd,floor,config.collectors),batches=await batchSummaries(client,tenantId,window.windowStart,window.windowEnd,config.collectors.map(collector=>collector.collectorId));
      const digest=TrendDigestSchema.parse(buildTrendDigest({digestId:id,tenantId,date:day,config,configHash:hash,generatedAt:at,...window,observations:source,batches})),recordDigest=trendDigest(digest);
      await client.query('INSERT INTO camery_trends.digests(tenant_id,digest_id,digest_date,config_version,config_hash,generated_at,record,record_digest) VALUES($1,$2,$3::date,$4,$5,$6::timestamptz,$7::jsonb,$8)',[tenantId,id,day,config.version,hash,at,JSON.stringify(digest),recordDigest]);
      await client.query('INSERT INTO camery_trends.producer_inbox(tenant_id,digest_id,generated_at) VALUES($1,$2,$3::timestamptz)',[tenantId,id,at]);
      return {kind:'published',digest};
    });
  }
  async readDigest(suppliedTenant:string,id:string):Promise<TrendDigest|null>{
    const tenantId=trendTenant(suppliedTenant);digestId(id);
    return trendTransaction(this.pool,'read daily digest',true,null,async client=>{const result=await client.query<DigestRow>('SELECT digest_id,record,record_digest,config_hash,config_version,digest_date::text FROM camery_trends.digests WHERE tenant_id=$1 AND digest_id=$2',[tenantId,id]);return result.rows[0]?storedDigest(result.rows[0],tenantId):null;});
  }
  async readInbox(suppliedTenant:string,limit=20,cursor?:TrendInboxCursor):Promise<TrendInboxPage>{
    const tenantId=trendTenant(suppliedTenant);if(!Number.isInteger(limit)||limit<1||limit>100)throw new TrendsError('INVALID_INPUT','inbox page size');
    const captured=cursor?trendSnapshot(cursor):null,after=captured?{generatedAt:trendInstant(captured.generatedAt),digestId:digestId(captured.digestId)}:null;
    return trendTransaction(this.pool,'read producer inbox',true,null,async client=>{
      const result=await client.query<{digest_id:string;digest_date:string;config_version:string;generated_at:string;read_at:string|null}>(`SELECT d.digest_id,d.digest_date::text,d.config_version,${utc('i.generated_at')} AS generated_at,${utc('i.read_at')} AS read_at FROM camery_trends.producer_inbox i JOIN camery_trends.digests d ON d.tenant_id=i.tenant_id AND d.digest_id=i.digest_id WHERE i.tenant_id=$1${after?' AND (i.generated_at,i.digest_id)<($3::timestamptz,$4)':''} ORDER BY i.generated_at DESC,i.digest_id DESC LIMIT $2`,after?[tenantId,limit+1,after.generatedAt,after.digestId]:[tenantId,limit+1]);
      const items=result.rows.slice(0,limit).map(row=>({digestId:row.digest_id,date:row.digest_date,configVersion:row.config_version,generatedAt:trendInstant(row.generated_at),readAt:row.read_at?trendInstant(row.read_at):null})),last=items.at(-1);
      return {items,nextCursor:result.rows.length>limit&&last?{generatedAt:last.generatedAt,digestId:last.digestId}:null};
    });
  }
  async markRead(suppliedTenant:string,id:string,at:string):Promise<void>{
    const tenantId=trendTenant(suppliedTenant),instant=trendInstant(at);digestId(id);
    await trendTransaction(this.pool,'mark digest read',false,null,async client=>{await client.query('UPDATE camery_trends.producer_inbox SET read_at=COALESCE(read_at,$3::timestamptz) WHERE tenant_id=$1 AND digest_id=$2',[tenantId,id,instant]);});
  }
  async differentiate(suppliedTenant:string,version:string,segment:TrendDifferentiationSegment,asOf:string,minDistinctItems=3):Promise<TrendDifferentiationResult>{
    const report=await this.differentiateBatch(suppliedTenant,version,[segment],asOf,minDistinctItems),result=report.results[0];if(!result)throw new TrendsError('STORAGE_FAILED','differentiation result');return result;
  }
  async differentiateBatch(suppliedTenant:string,version:string,segments:readonly TrendDifferentiationSegment[],asOf:string,minDistinctItems=3):Promise<TrendDifferentiationBatch>{
    const tenantId=trendTenant(suppliedTenant),input=trendSnapshot(segments),end=trendInstant(asOf);configVersion(version);
    if(!Array.isArray(input)||input.length<1||input.length>16)throw new TrendsError('INVALID_INPUT','differentiation batch size');
    const captured=input.map(segment=>{const parsed=TrendDifferentiationSegmentSchema.safeParse(segment);if(!parsed.success)throw new TrendsError('INVALID_INPUT','differentiation segment');return parsed.data;});
    if(!Number.isInteger(minDistinctItems)||minDistinctItems<1||minDistinctItems>100)throw new TrendsError('INVALID_INPUT','differentiation threshold');
    return trendTransaction(this.pool,'read differentiation evidence',true,null,async client=>{
      const registered=await client.query<{config:unknown;config_hash:string}>('SELECT config,config_hash FROM camery_trends.digest_schedules WHERE tenant_id=$1 AND config_version=$2',[tenantId,version]),row=registered.rows[0];
      if(!row)throw new TrendsError('SCHEDULE_NOT_FOUND','differentiation coverage');const config=trendConfig(row.config);
      if(config.version!==version||trendDigest(config)!==row.config_hash)throw new TrendsError('STORAGE_FAILED','differentiation configuration');
      const floor=new Date(Date.parse(end)-30*86_400_000).toISOString(),source=await observations(client,tenantId,end,floor,config.collectors),coverage=new Map(config.collectors.map(collector=>[collector.collectorId,collector.platforms])),eligible=source.filter(observation=>{
        const sourceAt=Date.parse(observation.record.publishedAt??observation.record.collectedAt);return coverage.get(observation.collectorId)?.includes(observation.record.platform)&&sourceAt>=Date.parse(floor)&&sourceAt<Date.parse(end);
      });
      try{
        const results:TrendDifferentiationResult[]=[];let resultBytes=2;
        for(const segment of captured){
          const result=trendSnapshot(analyzeTrendDifferentiation({segment,observations:eligible,asOf:end,minDistinctItems}));
          resultBytes+=Buffer.byteLength(JSON.stringify(result),'utf8')+(results.length?1:0);
          if(resultBytes>67_108_864)throw new TrendsError('SOURCE_LIMIT','differentiation batch result capacity');
          results.push(result);
        }
        return {tenantId,configVersion:version,configHash:row.config_hash,asOf:end,windowStart:floor,evidenceHash:trendDigest(eligible),coverage:{observationCount:eligible.length,collectorIds:config.collectors.map(collector=>collector.collectorId),platforms:[...new Set(config.collectors.flatMap(collector=>collector.platforms))].sort()},results};
      }
      catch(error){if(error instanceof TrendRuleError)throw new TrendsError('INVALID_INPUT','differentiation input');throw error;}
    });
  }
}
