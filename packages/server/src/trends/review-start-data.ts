import {TrendReviewPresetSchema,TrendReviewPreparationSchema,type TrendReviewPreset,type TrendReviewPreparation} from '@camery/ir/trend-review-start';
import type {TrendReviewReport} from '@camery/ir/trend-review';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import type {BibleTextProfile} from '../bible-config.js';
import {TrendsError} from './contracts.js';

export const trendReviewStartDigest=(input:unknown)=>projectCommandDigest(input,262144,'trend review start digest');
export function trendReviewPresetDigest(value:Pick<TrendReviewPreset,'role'|'taskBudget'|'allocationBudget'|'model'>){return trendReviewStartDigest({role:value.role,taskBudget:value.taskBudget,allocationBudget:value.allocationBudget,model:value.model});}
export function captureTrendReviewPreset(input:unknown):Readonly<TrendReviewPreset>{
  const value=captureProjectCommand(TrendReviewPresetSchema,input,'trend review preset',65536);
  if(trendReviewPresetDigest(value)!==value.digest)throw new TrendsError('CONFIG_CONFLICT','trend review preset digest');return value;
}
export function createTrendReviewPreset(text:BibleTextProfile,role:TrendReviewPreset['role']):Readonly<TrendReviewPreset>{
  const budget={maxSteps:8,maxTokens:text.limits.tokens,maxCostMicros:text.limits.costMicros,currency:text.currency};
  const body={role,taskBudget:budget,allocationBudget:budget,model:{connectionId:text.connectionId,modelIdentity:text.modelIdentity,modeDigest:text.modeDigest,evidence:'live_model',modelTier:'balanced',currency:text.currency,reservation:text.reservation,...(text.pricing?{pricing:text.pricing}:{})}};
  return captureTrendReviewPreset({...body,label:text.label,digest:trendReviewStartDigest(body)});
}
export function captureTrendReviewPreparation(input:unknown):Readonly<TrendReviewPreparation>{
  const value=captureProjectCommand(TrendReviewPreparationSchema,input,'stored trend review preparation',65536),{preparationDigest,...body}=value;
  captureTrendReviewPreset(value.preset);if(trendReviewStartDigest(body)!==preparationDigest)throw new TrendsError('CONFIG_CONFLICT','trend review preparation digest');return value;
}
/** Check the actual original analysis before any decision, including when replaying an already archived paid source. */
export function assertPreparedTrendReviewReport(preparation:TrendReviewPreparation,report:TrendReviewReport){
  const original=captureTrendReviewPreparation(preparation),text=report.results[0]?.segment.text;
  if(text===undefined||report.analysis.configHash!==original.configHash||trendReviewStartDigest(text)!==original.selectionDigest||trendReviewStartDigest({source:report.source,text})!==original.sourceDigest)throw new TrendsError('SOURCE_CHANGED','trend review frozen preparation source');
}
