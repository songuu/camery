import type {ModeDefinition} from '@camery/model-modes';
import type {VoiceCastingPreparation} from '@camery/ir/voice-casting';

/** Preparation facts only. New paid execution must independently re-read source, quota and authorization dates. */
export function voiceCastingBlockers(input:{context:VoiceCastingPreparation['context'];mode:ModeDefinition;cost:VoiceCastingPreparation['cost'];budgetCap:VoiceCastingPreparation['budgetCap'];observedAt:string;referenceCount:number}):string[]{
  const {context,mode,cost,budgetCap}=input,blockers:string[]=context.blockers.filter(value=>value!=='TTS_EXECUTOR_NOT_CONFIGURED'),spec=context.voiceRoot.production;
  if(spec?.kind==='voice'&&spec.source.kind==='cloned'&&spec.authorization.state==='declared'){
    const day=input.observedAt.slice(0,10);if(spec.authorization.signedOn>day)blockers.push('VOICE_AUTHORIZATION_NOT_YET_EFFECTIVE');if(spec.authorization.expiresOn!==null&&spec.authorization.expiresOn<day)blockers.push('VOICE_AUTHORIZATION_EXPIRED');
  }
  if(cost.status==='unknown')blockers.push('COST_UNKNOWN');else if(cost.currency!==budgetCap.currency)blockers.push('BUDGET_CURRENCY_MISMATCH');else if(BigInt(cost.totalMicros!)>BigInt(budgetCap.maximumMicros))blockers.push('BUDGET_CAP_EXCEEDED');
  if(mode.capabilities.maxConcurrency.value===null||mode.capabilities.maxConcurrency.verification==='unverified')blockers.push('CONCURRENCY_UNKNOWN');if(input.referenceCount)blockers.push('AUDIO_REFERENCE_TRANSFER_REQUIRED');
  return blockers;
}
