import {z} from 'zod';
import {TREND_SIGNAL_PROTOCOL,TrendIntakeEnvelopeSchema,TrendIntakeReceiptSchema,TrendSignalInputSchema} from '@camery/ir/trend-intake';
import type {IntakeReason,TrendIntakeItemResult,TrendIntakeReceipt} from '@camery/ir/trend-intake';
import {IntakeError,CollectorContextSchema as Host} from './contracts.js';
import type {CollectorContext,IntakeKey,IntakeRepository,NormalizedTrendSignal} from './contracts.js';
import {intakeDigest,intakeSnapshot,normalizeTrendUrl,normalizeTrendTimestamp} from './data.js';

type Row={valid:true;record:NormalizedTrendSignal;raw:unknown;keys:IntakeKey[];digest:string}|{valid:false;reasons:IntakeReason[];fingerprint:string};
function decimal(input:string){const negative=input.startsWith('-'),body=negative?input.slice(1):input,[integer,fraction='']=body.split('.'),tail=fraction.replace(/0+$/,'');return `${negative&&!(integer==='0'&&!tail)?'-':''}${integer}${tail?'.'+tail:''}`;}
function prepare(input:unknown):Row{
  const parsed=TrendSignalInputSchema.safeParse(input);if(!parsed.success)return {valid:false,fingerprint:intakeDigest(input),reasons:parsed.error.issues.slice(0,32).map(issue=>({path:issue.path.map(String).join('.').slice(0,1000),code:'INVALID_FIELD',message:'字段格式、长度或必填信息不符合 camery.trend-signal/v1；概要最多500字、短引用最多100字，数字需提供口径。'}))};
  const value=parsed.data,record:NormalizedTrendSignal={...value,externalId:value.externalId??null,publishedAt:value.publishedAt?normalizeTrendTimestamp(value.publishedAt):null,collectedAt:normalizeTrendTimestamp(value.collectedAt),rank:value.rank??null,canonicalUrl:normalizeTrendUrl(value.url),tags:[...new Set(value.tags)].sort(),metrics:value.metrics.map(metric=>({...metric,value:decimal(metric.value)})).sort((left,right)=>{const a=JSON.stringify([left.name,left.unit,left.window,left.kind]),b=JSON.stringify([right.name,right.unit,right.window,right.kind]);return a<b?-1:a>b?1:0;})};
  const texts=[...(record.externalId===null?[]:[JSON.stringify({kind:'external',platform:record.platform,id:record.externalId})]),JSON.stringify({kind:'url',url:record.canonicalUrl})],keys=texts.map(text=>({text,digest:intakeDigest(text)}));
  // A changed collection time, ranking, metric or content remains a new immutable observation.
  return {valid:true,raw:input,record,keys,digest:intakeDigest({...record,url:record.canonicalUrl})};
}
function reject(index:number,reasons:IntakeReason[]):TrendIntakeItemResult{return {index,status:'rejected',signalId:null,itemId:null,reasons};}

/** All adapters call this application. dryRun simulates local overlays inside a repository read-only transaction. */
export class TrendIntakeApplication{
  constructor(private readonly repository:IntakeRepository,private readonly now:()=>string=()=>new Date().toISOString()){}
  async submit(suppliedContext:CollectorContext,input:unknown):Promise<TrendIntakeReceipt>{
    const captured=intakeSnapshot(input),envelope=TrendIntakeEnvelopeSchema.safeParse(captured),host=Host.safeParse(intakeSnapshot(suppliedContext));
    if(!envelope.success||!host.success)throw new IntakeError('INVALID_INPUT','batch envelope');const command=envelope.data,context=host.data;
    if(command.collectorId!==context.collectorId)throw new IntakeError('COLLECTOR_MISMATCH','collector binding');
    const rows=command.items.map(prepare),requestHash=intakeDigest({schema:TREND_SIGNAL_PROTOCOL,collectorId:command.collectorId,items:rows.map(row=>row.valid?row.record:{invalid:row.fingerprint})}),scope={tenantId:context.tenantId,collectorId:context.collectorId};
    return this.repository.transaction(scope,command.dryRun,async transaction=>{
      const previous=await transaction.findBatch(command.idempotencyKey);
      if(previous){
        if(previous.requestHash!==requestHash)throw new IntakeError('IDEMPOTENCY_CONFLICT','batch identity');
        if(previous.receipt.items.some((item,index)=>{const row=rows[index];return item.status!=='rejected'&&row?.valid&&!context.allowedPlatforms.includes(row.record.platform);}))throw new IntakeError('COLLECTOR_MISMATCH','replay platform scope');
        return TrendIntakeReceiptSchema.parse({...previous.receipt,dryRun:command.dryRun,replayed:true});
      }
      const clock=this.now();if(!z.iso.datetime({offset:true}).safeParse(clock).success||!Number.isFinite(Date.parse(clock)))throw new IntakeError('STORAGE_FAILED','host timestamp');const receivedAt=new Date(clock).toISOString();
      const plannedKeys=new Map<string,{text:string;itemId:string}>(),plannedSignals=new Map<string,{signalDigest:string;itemId:string}>(),results:TrendIntakeItemResult[]=[];
      for(const [index,row] of rows.entries()){
        if(!row.valid){results.push(reject(index,row.reasons));continue;}
        if(!context.allowedPlatforms.includes(row.record.platform)){results.push(reject(index,[{path:'platform',code:'PLATFORM_NOT_ALLOWED',message:'当前采集器未配置该平台。'}]));continue;}
        const known=await transaction.findKeys(row.keys),owners=new Set<string>();
        for(const entry of known){if(entry.key.text!==row.keys.find(key=>key.digest===entry.key.digest)?.text)throw new IntakeError('STORAGE_FAILED','item-key digest collision');owners.add(entry.itemId);}
        for(const key of row.keys){const entry=plannedKeys.get(key.digest);if(entry){if(entry.text!==key.text)throw new IntakeError('STORAGE_FAILED','item-key digest collision');owners.add(entry.itemId);}}
        if(owners.size>1){results.push(reject(index,[{path:'url',code:'IDENTITY_CONFLICT',message:'平台条目标识与来源URL已指向不同条目，未自动归并。'}]));continue;}
        const itemId=[...owners][0]??`item_${intakeDigest({tenantId:context.tenantId,key:row.keys[0]!.text})}`,signalDigest=intakeDigest({tenantId:context.tenantId,collectorId:context.collectorId,observation:row.digest}),signalId=`signal_${signalDigest}`;
        const existing=plannedSignals.get(signalId)??await transaction.findSignal(signalId);
        if(existing){if(existing.signalDigest!==signalDigest||existing.itemId!==itemId)throw new IntakeError('STORAGE_FAILED','observation identity');results.push({index,status:'duplicate',signalId,itemId,reasons:[]});continue;}
        if(!command.dryRun){if(!owners.size)await transaction.putItem(itemId,receivedAt);await transaction.putKeys(row.keys,itemId);await transaction.putSignal({tenantId:context.tenantId,collectorId:context.collectorId,signalId,itemId,signalDigest,batchKey:command.idempotencyKey,receivedAt,record:row.record,raw:row.raw});}
        for(const key of row.keys)plannedKeys.set(key.digest,{text:key.text,itemId});plannedSignals.set(signalId,{signalDigest,itemId});results.push({index,status:'accepted',signalId,itemId,reasons:[]});
      }
      const receipt=TrendIntakeReceiptSchema.parse({schema:'camery.trend-intake-receipt/v1',tenantId:context.tenantId,collectorId:context.collectorId,idempotencyKey:command.idempotencyKey,requestHash,receivedAt,dryRun:command.dryRun,replayed:false,counts:{accepted:results.filter(row=>row.status==='accepted').length,duplicate:results.filter(row=>row.status==='duplicate').length,rejected:results.filter(row=>row.status==='rejected').length},items:results});
      if(!command.dryRun)await transaction.putBatch(receipt);return receipt;
    });
  }
}
