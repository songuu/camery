import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {CompliancePolicyBaseSchema,createCompliancePolicyDraft,type CompliancePolicyBase,type CompliancePolicyDraft} from './compliance-policy-draft.js';

export const COMPLIANCE_POLICY_DRAFT_FILE_BYTES=2_101_248;
const OwnerSchema=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type CompliancePolicyDraftOwner=z.infer<typeof OwnerSchema>;
const FileSchema=z.strictObject({schema:z.literal('camery.compliance-policy-draft/local-v1'),owner:OwnerSchema,base:CompliancePolicyBaseSchema,text:z.string().max(262144),savedAt:z.iso.datetime({precision:3}),authority:z.literal('local_edit_only')});
export type CompliancePolicyDraftFile=z.infer<typeof FileSchema>;
export class CompliancePolicyDraftFileError extends Error{
  override readonly name='CompliancePolicyDraftFileError';
  constructor(readonly code:'FILE_LIMIT'|'INVALID_FILE'){super(`Local compliance policy draft file failed (${code})`);}
}
function capture(input:unknown):CompliancePolicyDraftFile{
  try{
    const file=FileSchema.parse(snapshotJson(input,COMPLIANCE_POLICY_DRAFT_FILE_BYTES));
    // Only the base is a real policy; raw draft text may be empty or unfinished JSON.
    createCompliancePolicyDraft(file.base);return file;
  }catch(problem){throw new CompliancePolicyDraftFileError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'FILE_LIMIT':'INVALID_FILE');}
}
export function readCompliancePolicyDraftFile(bytes:Uint8Array):CompliancePolicyDraftFile{
  if(bytes.byteLength>COMPLIANCE_POLICY_DRAFT_FILE_BYTES)throw new CompliancePolicyDraftFileError('FILE_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new CompliancePolicyDraftFileError('INVALID_FILE');}
  return capture(input);
}
export type CompliancePolicyDraftFileMatch='same_base'|'different_base'|'different_owner';
export function compliancePolicyDraftFileMatch(file:CompliancePolicyDraftFile,owner:CompliancePolicyDraftOwner,base:CompliancePolicyBase):CompliancePolicyDraftFileMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.projectKey!==owner.projectKey||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  return file.base.presetDigest===base.presetDigest&&file.base.policy.digest===base.policy.digest&&file.base.policy.json===base.policy.json?'same_base':'different_base';
}
export function compliancePolicyRawDraftBlob(owner:CompliancePolicyDraftOwner,draft:CompliancePolicyDraft):Blob{
  const file=capture({schema:'camery.compliance-policy-draft/local-v1',owner,base:draft.base,text:draft.text,savedAt:new Date().toISOString(),authority:'local_edit_only'}),blob=new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'});
  if(blob.size>COMPLIANCE_POLICY_DRAFT_FILE_BYTES)throw new CompliancePolicyDraftFileError('FILE_LIMIT');return blob;
}
