import type {TrendDigest,TrendDigestConfig} from '@camery/ir/trends';
import type {TrendObservation,TrendBatchSummary} from './engine.js';
import {compareNewestTrendObservations,compareTrendTimestamps,TrendRuleError} from './observation-time.js';

function instant(value:string){const at=Date.parse(value);if(!Number.isFinite(at))throw new TrendRuleError('collector timestamp');return at;}
/** Same push-time rule for daily publications and explicit rolling-window health reads. */
export function projectTrendCollectorStatus(config:TrendDigestConfig,windowStart:string,windowEnd:string,observations:readonly TrendObservation[],batches:readonly TrendBatchSummary[],windowLabel='当天'){
  const start=instant(windowStart),end=instant(windowEnd);if(start>=end)throw new TrendRuleError('collector window');
  const notices:TrendDigest['notices']=[];
  const collectors:TrendDigest['collectors']=config.collectors.map(collector=>{
    const ownBatches=batches.filter(batch=>batch.collectorId===collector.collectorId&&instant(batch.receivedAt)<end);
    const ownObservations=observations.filter(observation=>observation.collectorId===collector.collectorId&&collector.platforms.includes(observation.record.platform)&&instant(observation.receivedAt)<end&&instant(observation.record.collectedAt)<end).sort(compareNewestTrendObservations);
    const lastBatch=ownBatches.reduce<TrendBatchSummary|null>((latest,batch)=>!latest||compareTrendTimestamps(batch.receivedAt,latest.receivedAt)>0?batch:latest,null);
    const recent=ownBatches.filter(batch=>instant(batch.receivedAt)>=start);
    const counts=recent.reduce((total,batch)=>{if(![batch.accepted,batch.duplicate,batch.rejected].every(value=>Number.isSafeInteger(value)&&value>=0))throw new TrendRuleError('collector batch counts');return {accepted:total.accepted+batch.accepted,duplicate:total.duplicate+batch.duplicate,rejected:total.rejected+batch.rejected};},{accepted:0,duplicate:0,rejected:0});
    const total=counts.accepted+counts.duplicate+counts.rejected;
    if(!Number.isSafeInteger(total))throw new TrendRuleError('collector count overflow');
    const inactive=end-Math.max(instant(lastBatch?.receivedAt??collector.enabledAt),instant(collector.enabledAt))>=config.inactiveAfterDays*86_400_000;
    if(inactive)notices.push({code:'COLLECTOR_INACTIVE',message:`采集器在 ${config.inactiveAfterDays} 天内无推送；以批次接收时间计，采集时间不能替代推送时间。`,collectorId:collector.collectorId,severity:'warning'});
    if(counts.rejected)notices.push({code:'COLLECTOR_REJECTIONS',message:`${windowLabel}推送拒收 ${counts.rejected}/${total} 条；拒收率按批次接收窗口统计，含重复条目。`,collectorId:collector.collectorId,severity:'warning'});
    return {collectorId:collector.collectorId,label:collector.label,enabledAt:collector.enabledAt,platforms:[...collector.platforms],lastBatchAt:lastBatch?.receivedAt??null,lastCollectedAt:ownObservations[0]?.record.collectedAt??null,counts,rejectionRate:total?counts.rejected/total:null,inactive};
  });
  return {collectors,notices};
}
