import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {QualityLaunchCapabilitiesSchema} from '@camery/ir/quality-launch';
import {QUALITY_POLICY_BYTES,validateQualityPolicy,QualityError,type QualityPolicy} from '@camery/script/quality/policy';
import {screenplayPreparationHash} from './screenplay-prepare-pending.js';

const Preset=QualityLaunchCapabilitiesSchema.shape.preset.unwrap(),Policy=Preset.shape.policy;
export const QualityPolicyBaseSchema=z.strictObject({presetDigest:Preset.shape.digest,policy:Policy.extend({configuration:Policy.shape.configuration.unwrap()})});
export type QualityPolicyBase=z.infer<typeof QualityPolicyBaseSchema>;
export interface QualityPolicyDraft{base:QualityPolicyBase;text:string}
export class QualityPolicyDraftError extends Error{
  override readonly name='QualityPolicyDraftError';
  constructor(readonly code:'INVALID_JSON'|'INVALID_POLICY'|'INPUT_LIMIT'|'BASE_UNAVAILABLE'|'REVISION_REQUIRED',readonly path='$'){super(`Quality policy draft failed (${code}) at ${path}`);}
}
function parse(text:string):QualityPolicy{
  if(new TextEncoder().encode(text).byteLength>QUALITY_POLICY_BYTES)throw new QualityPolicyDraftError('INPUT_LIMIT');
  let value:unknown;try{value=JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text);}catch{throw new QualityPolicyDraftError('INVALID_JSON');}
  try{return validateQualityPolicy(value);}catch(problem){throw new QualityPolicyDraftError(problem instanceof QualityError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_POLICY',problem instanceof QualityError?problem.path:'$');}
}
async function source(input:QualityPolicyBase):Promise<{base:QualityPolicyBase;policy:QualityPolicy}>{
  try{
    const base=QualityPolicyBaseSchema.parse(snapshotJson(input,2_101_248)),policy=parse(base.policy.configuration.json);
    if(policy.id!==base.policy.id||policy.revision!==base.policy.revision||policy.label!==base.policy.label||policy.guidanceStatus!==base.policy.guidanceStatus||await screenplayPreparationHash(policy)!==base.policy.configuration.digest)throw new QualityPolicyDraftError('BASE_UNAVAILABLE');
    return {base,policy};
  }catch{throw new QualityPolicyDraftError('BASE_UNAVAILABLE');}
}
function policyJson(policy:QualityPolicy):string{
  const encoder=new TextEncoder(),readable=JSON.stringify(policy,null,2),compact=JSON.stringify(policy),text=encoder.encode(readable).byteLength<=QUALITY_POLICY_BYTES?readable:compact;
  if(encoder.encode(text).byteLength>QUALITY_POLICY_BYTES)throw new QualityPolicyDraftError('INPUT_LIMIT');return text;
}
/** A configuration proposal keeps the deployment source and grants no activation or review authority. */
export async function createQualityPolicyDraft(input:QualityPolicyBase):Promise<QualityPolicyDraft>{const {base,policy}=await source(input);return {base,text:policyJson(policy)};}
export async function prepareQualityPolicyDraft(draft:QualityPolicyDraft):Promise<QualityPolicy>{
  const original=(await source(draft.base)).policy,next=parse(draft.text);
  if(next.id===original.id&&next.revision<=original.revision&&JSON.stringify(next)!==JSON.stringify(original))throw new QualityPolicyDraftError('REVISION_REQUIRED','revision');
  return next;
}
export function qualityPolicyDraftBlob(input:QualityPolicy):Blob{
  const file=new Blob([policyJson(validateQualityPolicy(input))],{type:'application/json;charset=utf-8'});
  if(file.size>QUALITY_POLICY_BYTES)throw new QualityPolicyDraftError('INPUT_LIMIT');return file;
}
