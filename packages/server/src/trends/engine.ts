import {TrendDateSchema,TrendDigestConfigSchema,type TrendDigest,type TrendDigestConfig} from '@camery/ir/trends';
import type {NormalizedTrendSignal} from '../intake/contracts.js';
import {compareNewestTrendObservations,TrendRuleError} from './observation-time.js';
import {projectTrendCollectorStatus} from './collector-status.js';
import {trendObservationGroupKey} from './observation-group.js';
export {TrendRuleError} from './observation-time.js';

export type TrendObservation={signalId:string;itemId:string;collectorId:string;receivedAt:string;record:NormalizedTrendSignal};
export type TrendBatchSummary={collectorId:string;receivedAt:string;accepted:number;duplicate:number;rejected:number};
export interface BuildTrendDigestInput{
  digestId:string;tenantId:string;date:string;config:TrendDigestConfig;configHash:string;generatedAt:string;
  windowStart:string;windowEnd:string;observations:readonly TrendObservation[];batches:readonly TrendBatchSummary[];
}
const DAY=86_400_000;
const compareText=(left:string,right:string)=>left<right?-1:left>right?1:0;
function instant(value:string):number{const result=Date.parse(value);if(!Number.isFinite(result))throw new TrendRuleError('timestamp');return result;}
function copyRecord(record:NormalizedTrendSignal):NormalizedTrendSignal{return {...record,rank:record.rank?{...record.rank}:null,metrics:record.metrics.map(metric=>({...metric})),tags:[...record.tags],screenshots:[...record.screenshots]};}

/** Deterministic rules only. The host supplies a complete bounded history and a tenant-local calendar window. */
export function buildTrendDigest(input:BuildTrendDigestInput):TrendDigest{
  const parsedConfig=TrendDigestConfigSchema.safeParse(input.config);
  if(!parsedConfig.success||!TrendDateSchema.safeParse(input.date).success)throw new TrendRuleError('digest configuration');
  const config=parsedConfig.data,start=instant(input.windowStart),end=instant(input.windowEnd);
  if(start>=end||instant(input.generatedAt)<end||input.observations.length>20_000||input.batches.length>20_000)throw new TrendRuleError('digest window or history limit');
  const oldest=end-(config.staleAfterDays+7)*DAY,staleBefore=end-config.staleAfterDays*DAY;
  const registered=new Map(config.collectors.map(collector=>[collector.collectorId,collector]));
  const observations=input.observations.filter(observation=>{
    const collector=registered.get(observation.collectorId);
    const received=instant(observation.receivedAt),collected=instant(observation.record.collectedAt);
    // The host also supplies each item's older latest record, so all-expired data stays distinguishable from no history.
    return !!collector&&collector.platforms.includes(observation.record.platform)&&received<end&&collected<end;
  }).sort(compareNewestTrendObservations);
  const batches=input.batches.filter(batch=>{
    if(![batch.accepted,batch.duplicate,batch.rejected].every(value=>Number.isSafeInteger(value)&&value>=0))throw new TrendRuleError('batch counts');
    const collector=registered.get(batch.collectorId),received=instant(batch.receivedAt);
    return !!collector&&received<end;
  });
  const notices:TrendDigest['notices']=[];
  const notice=(code:TrendDigest['notices'][number]['code'],message:string,collectorId:string|null=null,severity:'info'|'warning'='info')=>notices.push({code,severity,collectorId,message});
  if(!config.collectors.length)notice('NO_REGISTERED_COLLECTORS','未登记采集器；覆盖范围仅包含配置登记的平台与采集器，不能据此推断市场没有内容。');
  const newObservations=observations.filter(observation=>instant(observation.record.collectedAt)>=start).length;
  if(!newObservations)notice('NO_NEW_DATA','当天没有采集时间落在窗口内的新观察；晚到推送与历史观察不计作当天新数据。');
  if(!observations.length)notice('NO_HISTORY','登记采集器在可用历史范围内没有观察；简报不能判断趋势或机会。');
  const collectedTimes=observations.filter(observation=>instant(observation.record.collectedAt)>=oldest).map(observation=>instant(observation.record.collectedAt));
  const historyStart=collectedTimes.length?new Date(Math.min(...collectedTimes)).toISOString():null;
  const historyEnd=collectedTimes.length?new Date(Math.max(...collectedTimes)).toISOString():null;
  const sevenDayHistoryAvailable=historyStart!==null&&instant(historyStart)<=end-7*DAY;
  const grouped=new Map<string,Map<string,TrendObservation[]>>();
  for(const observation of observations){
    const key=trendObservationGroupKey(observation.record);let items=grouped.get(key);if(!items){items=new Map();grouped.set(key,items);}
    const history=items.get(observation.itemId)??[];history.push(observation);items.set(observation.itemId,history);
  }
  const staleItemIds=new Set<string>(),freshItemIds=new Set<string>();let missingMomentum=false;
  const groups:TrendDigest['groups']=[];
  for(const [key,items] of [...grouped.entries()].sort(([left],[right])=>compareText(left,right))){
    const [platform,list,period,scope]=JSON.parse(key) as [string,string|null,string|null,string|null];
    const entries:TrendDigest['groups'][number]['items']=[];
    for(const history of items.values()){
      const current=history[0]!;const sourceAt=current.record.publishedAt??current.record.collectedAt;
      if(instant(sourceAt)<staleBefore||instant(sourceAt)>=end){staleItemIds.add(current.itemId);continue;}
      freshItemIds.add(current.itemId);
      const baseline=history.find(observation=>{
        const age=instant(current.record.collectedAt)-instant(observation.record.collectedAt);
        return instant(observation.record.collectedAt)>=oldest&&age>=7*DAY&&age<=8*DAY;
      });
      const momentum=sevenDayHistoryAvailable&&current.record.rank&&baseline?.record.rank?{rankPositionChange:baseline.record.rank.position-current.record.rank.position,baselineCollectedAt:baseline.record.collectedAt,currentCollectedAt:current.record.collectedAt}:null;
      if(momentum===null)missingMomentum=true;
      entries.push({signalId:current.signalId,itemId:current.itemId,collectorId:current.collectorId,receivedAt:current.receivedAt,sourceAt,record:copyRecord(current.record),momentum});
    }
    // Only comparable ranks within the same platform, list, period and scope share an ordering.
    entries.sort((left,right)=>(left.record.rank&&right.record.rank?left.record.rank.position-right.record.rank.position:0)||compareNewestTrendObservations(left,right)||compareText(left.itemId,right.itemId));
    if(entries.length>config.maxPerGroup)notice('GROUP_TRUNCATED',`${platform} 的一个榜单组仅展示前 ${config.maxPerGroup} 条；覆盖计数包含该组其余条目。`);
    if(entries.length)groups.push({platform,list,period,scope,items:entries.slice(0,config.maxPerGroup)});
  }
  const freshItems=freshItemIds.size,staleItems=[...staleItemIds].filter(id=>!freshItemIds.has(id)).length;
  if(staleItems&&!freshItems)notice('ALL_DATA_STALE','可用条目均已超过来源有效期或其来源时间不在截止时间之前，未列入当前趋势。');
  if(!sevenDayHistoryAvailable||missingMomentum)notice('INSUFFICIENT_SEVEN_DAY_HISTORY','部分条目缺少同平台、同榜单口径、同条目的至少七天排名基线，或条目未排名；momentum 为 null，不能据此判断增长。');
  const {collectors,notices:collectorNotices}=projectTrendCollectorStatus(config,input.windowStart,input.windowEnd,observations,batches);
  notices.push(...collectorNotices);
  return {schema:'camery.trend-digest/v1',digestId:input.digestId,tenantId:input.tenantId,date:input.date,configVersion:config.version,configHash:input.configHash,generatedAt:input.generatedAt,windowStart:input.windowStart,windowEnd:input.windowEnd,groups,notices,collectors,coverage:{historyStart,historyEnd,sevenDayHistoryAvailable,observationsConsidered:observations.length,freshItems,staleItems,newObservations,receivedBatches:batches.filter(batch=>instant(batch.receivedAt)>=start).length}};
}
