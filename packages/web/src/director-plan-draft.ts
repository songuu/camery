import {z} from 'zod';
import {DirectorPlanSchema,DIRECTOR_PLAN_BYTES,DIRECTOR_SCENE_CONTEXT_BYTES} from '@camery/ir/director-plan';
import {DirectorSceneContextSchema,directorSceneContextMatches,createDirectorPlan} from '@camery/ir/director-scene-context';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const DIRECTOR_DRAFT_BYTES=2_097_152;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Fields=z.strictObject({purpose:z.string().max(2000),emotion:z.string().max(4000),motifs:z.array(z.string().max(1000)).max(16),audienceKnowledge:z.string().max(4000),withheldKnowledge:z.string().max(2000),notes:z.string().max(4000)});
const DraftSchema=z.strictObject({schema:z.literal('camery.director-plan-draft/local-v2'),scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),actorId:DirectorPlanSchema.shape.id,id:DirectorPlanSchema.shape.id,originalPlan:DirectorPlanSchema.nullable(),context:DirectorSceneContextSchema,fields:Fields,plan:DirectorPlanSchema.nullable()})
  .refine(value=>{const c=value.context,s=c.source,o=value.originalPlan;return value.scope.projectId===c.projectKey&&directorSceneContextMatches({expectedProjectId:s.projectId,expectedSnapshotRevision:s.snapshotRevision,expectedWriteVersion:s.writeVersion,scene:s.scene},c)&&(!o||o.id===value.id&&o.basedOn.projectId===s.projectId&&o.basedOn.packageId===s.packageId&&o.basedOn.scene.id===s.scene.id);},{message:'Complete original director draft and scene binding'});
export type DirectorPlanDraft=z.infer<typeof DraftSchema>;
export type DirectorPlanFields=DirectorPlanDraft['fields'];

/** Raw fields may be unfinished; a frozen preview must still correspond to those exact fields and source. */
export function captureDirectorDraft(input:unknown):DirectorPlanDraft{
  try{
    const value=DraftSchema.parse(snapshotJson(input,DIRECTOR_DRAFT_BYTES,65536));snapshotJson(value.context,DIRECTOR_SCENE_CONTEXT_BYTES,65536);if(value.originalPlan)snapshotJson(value.originalPlan,DIRECTOR_PLAN_BYTES,65536);
    if(value.plan){if(value.originalPlan&&value.originalPlan.version>=Number.MAX_SAFE_INTEGER)throw new ApiError('INPUT_LIMIT');const f=value.fields,expected=createDirectorPlan({id:value.id,context:value.context,statement:{purpose:f.purpose,emotion:f.emotion,visualMotifs:f.motifs,audienceKnowledge:f.audienceKnowledge,withheldKnowledge:f.withheldKnowledge===''?null:f.withheldKnowledge,notes:f.notes}});if(!jsonEqual(value.plan,{...expected,version:value.originalPlan?value.originalPlan.version+1:1}))throw new ApiError('INVALID_REQUEST');snapshotJson(value.plan,DIRECTOR_PLAN_BYTES,65536);}
    freezeScreenplayPreparation(value);return value;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
export async function assertDirectorDraftSource(value:DirectorPlanDraft){
  const {digest,...body}=value.context;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');
}
export async function readDirectorDraft(bytes:Uint8Array):Promise<DirectorPlanDraft>{
  if(bytes.byteLength>DIRECTOR_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  const value=captureDirectorDraft(input);await assertDirectorDraftSource(value);return value;
}
export function exportDirectorDraft(input:DirectorPlanDraft){
  const value=captureDirectorDraft(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`director-plan-${value.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
