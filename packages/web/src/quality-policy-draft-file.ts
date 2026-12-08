import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {QualityPolicyBaseSchema,createQualityPolicyDraft,type QualityPolicyBase,type QualityPolicyDraft} from './quality-policy-draft.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const QUALITY_POLICY_DRAFT_FILE_BYTES=2_101_248;
const Owner=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type QualityPolicyDraftOwner=z.infer<typeof Owner>;
const File=z.strictObject({schema:z.literal('camery.quality-policy-draft/local-v1'),owner:Owner,base:QualityPolicyBaseSchema,text:z.string().max(262144),savedAt:z.iso.datetime({precision:3}),authority:z.literal('local_edit_only')});
export type QualityPolicyDraftFile=z.infer<typeof File>;
export class QualityPolicyDraftFileError extends Error{
  override readonly name='QualityPolicyDraftFileError';
  constructor(readonly code:'FILE_LIMIT'|'INVALID_FILE'){super(`Local quality policy draft file failed (${code})`);}
}
async function capture(input:unknown):Promise<QualityPolicyDraftFile>{
  try{
    const file=File.parse(snapshotJson(input,QUALITY_POLICY_DRAFT_FILE_BYTES));
    // The source is a real policy; the separate raw text may be empty, unfinished or contain escaped partial UTF-16.
    await createQualityPolicyDraft(file.base);freezeScreenplayPreparation(file);return file;
  }catch(problem){throw new QualityPolicyDraftFileError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'FILE_LIMIT':'INVALID_FILE');}
}
export async function readQualityPolicyDraftFile(bytes:Uint8Array):Promise<QualityPolicyDraftFile>{
  if(bytes.byteLength>QUALITY_POLICY_DRAFT_FILE_BYTES)throw new QualityPolicyDraftFileError('FILE_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new QualityPolicyDraftFileError('INVALID_FILE');}return capture(input);
}
export type QualityPolicyDraftFileMatch='same_base'|'different_base'|'different_owner';
export function qualityPolicyDraftFileMatch(file:QualityPolicyDraftFile,owner:QualityPolicyDraftOwner,base:QualityPolicyBase):QualityPolicyDraftFileMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.projectKey!==owner.projectKey||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  return file.base.presetDigest===base.presetDigest&&file.base.policy.configuration.digest===base.policy.configuration.digest&&file.base.policy.configuration.json===base.policy.configuration.json?'same_base':'different_base';
}
export async function qualityPolicyRawDraftBlob(owner:QualityPolicyDraftOwner,draft:QualityPolicyDraft):Promise<Blob>{
  const file=await capture({schema:'camery.quality-policy-draft/local-v1',owner,base:draft.base,text:draft.text,savedAt:new Date().toISOString(),authority:'local_edit_only'}),blob=new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'});
  if(blob.size>QUALITY_POLICY_DRAFT_FILE_BYTES)throw new QualityPolicyDraftFileError('FILE_LIMIT');return blob;
}
