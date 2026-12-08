import type {ModeDefinition} from '@camery/model-modes';
import type {VoiceCastingPreparation} from '@camery/ir/voice-casting';
import {estimateAnchorCastingCost} from './casting-cost.js';

/** Only a declared per-request quote can bound a request before its audio duration is measured. */
export function estimateVoiceCastingCost(mode:ModeDefinition,count:number):VoiceCastingPreparation['cost']{
  if(!Number.isSafeInteger(count)||count<1||count>8)throw new Error('Voice casting quote requires one to eight candidates');
  const evidence=mode.cost;
  if(evidence.value?.unit!=='request')return {status:'unknown',currency:evidence.value?.currency??null,unitMicros:null,totalMicros:null,source:evidence.source,verification:evidence.verification,reason:'VOICE_PRICE_REQUIRES_REQUEST_UNIT'};
  return estimateAnchorCastingCost(mode,count);
}
