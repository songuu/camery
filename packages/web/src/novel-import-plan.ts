import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {splitNovelText,type PreparedSource} from './uploads.js';

export const NOVEL_IMPORT_PLAN_BYTES=8192;
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),digest=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const OwnerSchema=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type NovelImportOwner=z.infer<typeof OwnerSchema>;
const title=z.string().min(1).max(200).refine(value=>{if(value!==value.trim()||!value.isWellFormed())return false;for(let index=0;index<value.length;index++){const code=value.charCodeAt(index);if(code<32||code===127)return false;}return true;});
const PlanSchema=z.strictObject({schema:z.literal('camery.novel-import-plan/local-v1'),owner:OwnerSchema,documentId:IntakeIdSchema,mode:z.enum(['new_source','append_existing']),initialRevision:count.max(1024),file:z.strictObject({title,digest,bytes:count.min(1).max(64_000_000),characters:count.min(1).max(16_000_000),batches:count.min(1).max(65)}),splitProfile:z.literal('utf16-250000-no-surrogate-split/v1'),createdAt:z.iso.datetime({precision:3}),sourceStatus:z.literal('local_resume_metadata'),serverProgress:z.literal('not_loaded')}).refine(value=>value.mode==='new_source'?value.initialRevision===0&&value.documentId===`source-novel-${value.file.digest}`:value.initialRevision>=1);
export type NovelImportPlan=z.infer<typeof PlanSchema>;
export class NovelImportPlanError extends Error{
  override readonly name='NovelImportPlanError';
  constructor(readonly code:'INVALID_PLAN'|'PLAN_LIMIT'|'OWNER_MISMATCH'|'FILE_MISMATCH'){super(`Novel import resume plan failed (${code})`);}
}
export function novelImportPlanMessage(problem:NovelImportPlanError):string{return {INVALID_PLAN:'恢复计划格式或原分批方式不完整，未使用当前文档代替原目标。',PLAN_LIMIT:'完整恢复计划超过 8 KiB，没有载入截断计划。',OWNER_MISMATCH:'恢复计划的租户、项目或用户与当前工作区不同，不能向该原目标发送。',FILE_MISMATCH:'所选文件的原字节摘要、长度或分批数与计划不符，未发送任何批次；请重新选择计划中的原文件。'}[problem.code];}
export function captureNovelImportPlan(input:unknown):NovelImportPlan{
  let value:NovelImportPlan;try{value=PlanSchema.parse(snapshotJson(input,NOVEL_IMPORT_PLAN_BYTES));}catch{throw new NovelImportPlanError('INVALID_PLAN');}
  Object.freeze(value.owner);Object.freeze(value.file);return Object.freeze(value);
}
export function novelImportOwnerMatches(plan:NovelImportPlan,owner:NovelImportOwner):boolean{return plan.owner.tenantId===owner.tenantId&&plan.owner.projectKey===owner.projectKey&&plan.owner.subjectId===owner.subjectId;}
export function createNovelImportPlan(owner:NovelImportOwner,prepared:PreparedSource,target?:{documentId:string;revision:number}):NovelImportPlan{
  if(prepared.format!=='novel'||prepared.novelText===null)throw new NovelImportPlanError('FILE_MISMATCH');
  return captureNovelImportPlan({schema:'camery.novel-import-plan/local-v1',owner,documentId:target?.documentId??`source-novel-${prepared.digest}`,mode:target?'append_existing':'new_source',initialRevision:target?.revision??0,file:{title:prepared.title,digest:prepared.digest,bytes:prepared.bytes.byteLength,characters:prepared.novelText.length,batches:splitNovelText(prepared.novelText).length},splitProfile:'utf16-250000-no-surrogate-split/v1',createdAt:new Date().toISOString(),sourceStatus:'local_resume_metadata',serverProgress:'not_loaded'});
}
/** The file is reselected, not embedded. Only matching bytes can supply the original batch bodies. */
export function matchNovelImportPlan(input:NovelImportPlan,owner:NovelImportOwner,prepared:PreparedSource):{plan:NovelImportPlan;prepared:PreparedSource}{
  const plan=captureNovelImportPlan(input);if(!novelImportOwnerMatches(plan,owner))throw new NovelImportPlanError('OWNER_MISMATCH');
  if(prepared.format!=='novel'||prepared.novelText===null||prepared.digest!==plan.file.digest||prepared.bytes.byteLength!==plan.file.bytes||prepared.novelText.length!==plan.file.characters||splitNovelText(prepared.novelText).length!==plan.file.batches)throw new NovelImportPlanError('FILE_MISMATCH');
  // A renamed local file must not replace the original title in the replayed first command.
  return {plan,prepared:Object.freeze({...prepared,title:plan.file.title})};
}
export function readNovelImportPlan(bytes:Uint8Array):NovelImportPlan{
  if(bytes.byteLength>NOVEL_IMPORT_PLAN_BYTES)throw new NovelImportPlanError('PLAN_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new NovelImportPlanError('INVALID_PLAN');}return captureNovelImportPlan(input);
}
export function exportNovelImportPlan(input:NovelImportPlan):void{
  const plan=captureNovelImportPlan(input),file=new Blob([JSON.stringify(plan,null,2)],{type:'application/json;charset=utf-8'});if(file.size>NOVEL_IMPORT_PLAN_BYTES)throw new NovelImportPlanError('PLAN_LIMIT');
  const url=URL.createObjectURL(file);try{const link=document.createElement('a');link.href=url;link.download=`novel-import-plan-${plan.documentId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
