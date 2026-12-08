import type {TrendDigestConfig} from '@camery/ir/trends';
import type {TrendHealthFreshness} from '@camery/ir/trend-health';
import type {TrendObservation} from './engine.js';
import {compareNewestTrendObservations,compareTrendTimestamps,TrendRuleError} from './observation-time.js';
import {trendObservationGroupKey} from './observation-group.js';

/** Recency describes the recorded source dates, never originality, demand or verified upstream availability. */
export function projectTrendSourceFreshness(config:TrendDigestConfig,windowStart:string,asOf:string,input:readonly TrendObservation[]):TrendHealthFreshness{
  const end=Date.parse(asOf);if(!Number.isFinite(end)||end-Date.parse(windowStart)!==86400000||input.length>20000)throw new TrendRuleError('source freshness window or capacity');
  const staleBefore=new Date(end-config.staleAfterDays*86400000).toISOString(),registered=new Map(config.collectors.map(row=>[row.collectorId,row.platforms]));
  const observations=input.filter(row=>registered.get(row.collectorId)?.includes(row.record.platform)&&compareTrendTimestamps(row.receivedAt,asOf)<0&&compareTrendTimestamps(row.record.collectedAt,asOf)<0).toSorted(compareNewestTrendObservations);
  let newObservations=0,receivedObservations=0,delayedReceivedObservations=0;
  const latestGroups=new Set<string>(),items=new Map<string,'fresh'|'expired'|'future'>(),priority={expired:0,future:1,fresh:2};
  for(const row of observations){
    const recentCollection=compareTrendTimestamps(row.record.collectedAt,windowStart)>=0,recentReceipt=compareTrendTimestamps(row.receivedAt,windowStart)>=0;
    if(recentCollection)newObservations++;if(recentReceipt){receivedObservations++;if(!recentCollection)delayedReceivedObservations++;}
    const key=JSON.stringify([trendObservationGroupKey(row.record),row.itemId]);if(latestGroups.has(key))continue;latestGroups.add(key);
    const sourceAt=row.record.publishedAt??row.record.collectedAt,state=compareTrendTimestamps(sourceAt,asOf)>=0?'future':compareTrendTimestamps(sourceAt,staleBefore)<0?'expired':'fresh',previous=items.get(row.itemId);
    if(previous===undefined||priority[state]>priority[previous])items.set(row.itemId,state);
  }
  const values=[...items.values()],freshItems=values.filter(value=>value==='fresh').length,expiredItems=values.filter(value=>value==='expired').length,futureItems=values.filter(value=>value==='future').length;
  const state=!config.collectors.length?'no_collectors':!observations.length?'no_history':freshItems>0?'fresh_sources':expiredItems===items.size?'all_expired':futureItems===items.size?'future_sources':'mixed_ineligible';
  return {asOf,windowStart,staleBefore,staleAfterDays:config.staleAfterDays,sourceAtPolicy:'publishedAt_or_collectedAt',latestPolicy:'latest_collection_per_group_item',state,observationsConsidered:observations.length,newObservations,receivedObservations,delayedReceivedObservations,itemsConsidered:items.size,freshItems,expiredItems,futureItems};
}
