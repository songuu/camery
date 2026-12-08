import type {ModeDefinition} from '@camery/model-modes';
import type {AnchorCastingPreparation} from '@camery/ir/anchor-casting';

/** Exact micro-units only: no binary floats, silent rounding or zero-price fallback for missing evidence. */
export function estimateAnchorCastingCost(mode:ModeDefinition,count:number):AnchorCastingPreparation['cost']{
  if(!Number.isSafeInteger(count)||count<1||count>8)throw new Error('Invalid anchor casting estimate count');
  const evidence=mode.cost;
  const unknown=(reason:string):AnchorCastingPreparation['cost']=>({status:'unknown',currency:evidence.value?.currency??null,unitMicros:null,totalMicros:null,source:evidence.source,verification:evidence.verification,reason});
  if(evidence.verification==='unverified'||!evidence.value)return unknown('PRICE_UNVERIFIED_OR_MISSING');
  if(!['image','request'].includes(evidence.value.unit))return unknown('PRICE_UNIT_UNSUPPORTED');
  const [whole,fraction='']=evidence.value.amount.split('.');
  if(whole===undefined||whole.length>120||fraction.slice(6).replace(/0/g,'')!=='')return unknown('PRICE_PRECISION_OR_CAPACITY');
  const unit=BigInt(whole)*1_000_000n+BigInt(fraction.slice(0,6).padEnd(6,'0'));
  return {status:'estimated',currency:evidence.value.currency,unitMicros:unit.toString(),totalMicros:(unit*BigInt(count)).toString(),source:evidence.source,verification:evidence.verification,reason:null};
}
