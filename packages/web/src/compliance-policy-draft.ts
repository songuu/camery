import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {ComplianceLaunchCapabilitiesSchema} from '@camery/ir/compliance-launch';
import {validatePolicy,ComplianceError,POLICY_BYTES,type Policy} from '@camery/compliance';

export const CompliancePolicyBaseSchema=z.strictObject({presetDigest:ComplianceLaunchCapabilitiesSchema.shape.preset.unwrap().shape.digest,policy:ComplianceLaunchCapabilitiesSchema.shape.preset.unwrap().shape.policy});
export type CompliancePolicyBase=z.infer<typeof CompliancePolicyBaseSchema>;
export interface CompliancePolicyDraft{base:CompliancePolicyBase;text:string}
export class CompliancePolicyDraftError extends Error{
  override readonly name='CompliancePolicyDraftError';
  constructor(readonly code:'INVALID_JSON'|'INVALID_POLICY'|'INPUT_LIMIT'|'BASE_UNAVAILABLE'|'REVISION_REQUIRED',readonly path='$'){super(`Compliance policy draft failed (${code}) at ${path}`);}
}

function policyText(text:string):Policy{
  if(new TextEncoder().encode(text).byteLength>POLICY_BYTES)throw new CompliancePolicyDraftError('INPUT_LIMIT');
  let value:unknown;try{value=JSON.parse(text.startsWith('\uFEFF')?text.slice(1):text);}catch{throw new CompliancePolicyDraftError('INVALID_JSON');}
  try{return validatePolicy(value);}catch(problem){throw new CompliancePolicyDraftError(problem instanceof ComplianceError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_POLICY',problem instanceof ComplianceError?problem.path:'$');}
}
function source(input:CompliancePolicyBase):{base:CompliancePolicyBase;policy:Policy}{
  try{
    const base=CompliancePolicyBaseSchema.parse(snapshotJson(input,2_101_248)),policy=policyText(base.policy.json);
    if(policy.id!==base.policy.id||policy.revision!==base.policy.revision||policy.label!==base.policy.label||policy.categories.length!==base.policy.categories||policy.rules.length!==base.policy.rules)throw new CompliancePolicyDraftError('BASE_UNAVAILABLE');
    return {base,policy};
  }catch{throw new CompliancePolicyDraftError('BASE_UNAVAILABLE');}
}
function policyJson(policy:Policy):string{
  const readable=JSON.stringify(policy,null,2),compact=JSON.stringify(policy),encoder=new TextEncoder();
  // Whitespace must not make a source-supported policy impossible to prepare.
  const text=encoder.encode(readable).byteLength<=POLICY_BYTES?readable:compact;
  if(encoder.encode(text).byteLength>POLICY_BYTES)throw new CompliancePolicyDraftError('INPUT_LIMIT');return text;
}
/** A local configuration proposal has no activation or approval authority. */
export function createCompliancePolicyDraft(input:CompliancePolicyBase):CompliancePolicyDraft{
  const {base,policy}=source(input);return {base,text:policyJson(policy)};
}
export function prepareCompliancePolicyDraft(draft:CompliancePolicyDraft):Policy{
  const original=source(draft.base).policy,next=policyText(draft.text);
  // A changed same-ID file must not silently reuse or roll back the source revision.
  if(next.id===original.id&&next.revision<=original.revision&&JSON.stringify(next)!==JSON.stringify(original))throw new CompliancePolicyDraftError('REVISION_REQUIRED','revision');
  return next;
}
export function compliancePolicyDraftBlob(input:Policy):Blob{
  const policy=validatePolicy(input),file=new Blob([policyJson(policy)],{type:'application/json;charset=utf-8'});
  if(file.size>POLICY_BYTES)throw new CompliancePolicyDraftError('INPUT_LIMIT');return file;
}
