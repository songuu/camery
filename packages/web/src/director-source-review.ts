import {z} from 'zod';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {captureDirectorDraft,assertDirectorDraftSource,DIRECTOR_DRAFT_BYTES,type DirectorPlanDraft} from './director-plan-draft.js';
import type {DirectorFormalView} from './director-plan-read.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const DIRECTOR_SOURCE_REVIEW_BYTES=DIRECTOR_DRAFT_BYTES*2+8192;
export type DirectorSourceReview={schema:'camery.director-source-review/local-v1';original:DirectorPlanDraft;next:DirectorPlanDraft};
const Review=z.strictObject({schema:z.literal('camery.director-source-review/local-v1'),original:z.unknown(),next:z.unknown()});

/** Two complete local intentions, not a formal receipt or authority to adopt either version. */
export async function captureDirectorSourceReview(input:unknown):Promise<DirectorSourceReview>{
  try{
    const value=Review.parse(snapshotJson(input,DIRECTOR_SOURCE_REVIEW_BYTES,65536)),original=captureDirectorDraft(value.original),next=captureDirectorDraft(value.next),before=original.context.source,after=next.context.source;
    if(!jsonEqual(original.scope,next.scope)||before.projectId!==after.projectId||before.packageId!==after.packageId||before.scene.id!==after.scene.id||after.snapshotRevision<before.snapshotRevision||after.writeVersion<before.writeVersion||!jsonEqual(original.fields,next.fields)||next.plan!==null||next.originalPlan===null&&next.id===original.id||next.originalPlan&&next.originalPlan.basedOn.snapshotRevision>after.snapshotRevision)throw new ApiError('INVALID_REQUEST');
    if(original.originalPlan&&next.originalPlan?.id===original.originalPlan.id&&(next.originalPlan.version<original.originalPlan.version||next.originalPlan.version===original.originalPlan.version&&!jsonEqual(next.originalPlan,original.originalPlan)))throw new ApiError('INVALID_REQUEST');
    await Promise.all([assertDirectorDraftSource(original),assertDirectorDraftSource(next)]);
    const result:DirectorSourceReview={schema:value.schema,original,next};freezeScreenplayPreparation(result);return result;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}

/** Stage a fresh local intention only after an explicit actual formal read; raw fields stay intact. */
export async function prepareDirectorSourceReview(original:DirectorPlanDraft,formal:DirectorFormalView,newId:string){
  const {head,context,plan}=formal,source=context.source;
  if(!head.canWrite||!head.actorId)throw new ApiError('FORBIDDEN');
  if(head.projectKey!==original.scope.projectId||head.projectId!==source.projectId||head.snapshotRevision!==source.snapshotRevision||head.writeVersion!==source.writeVersion||head.schemaVersion!=='0.9.0-draft')throw new ApiError('BAD_RESPONSE');
  return captureDirectorSourceReview({schema:'camery.director-source-review/local-v1',original,next:{schema:'camery.director-plan-draft/local-v2',scope:original.scope,actorId:head.actorId,id:plan?.id??newId,originalPlan:plan,context,fields:original.fields,plan:null}});
}

export function directorDraftSourceChanges(value:DirectorSourceReview){
  const before=new Map(value.original.context.source.readSet.map(pin=>[pin.id,pin.version])),after=new Map(value.next.context.source.readSet.map(pin=>[pin.id,pin.version]));
  return [...new Set([...before.keys(),...after.keys()])].flatMap(id=>before.get(id)===after.get(id)?[]:[{id,before:before.get(id)??null,after:after.get(id)??null}]);
}
export async function readDirectorSourceReview(bytes:Uint8Array){
  if(bytes.byteLength>DIRECTOR_SOURCE_REVIEW_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureDirectorSourceReview(input);
}
export function exportDirectorSourceReview(value:DirectorSourceReview){
  const data=snapshotJson(value,DIRECTOR_SOURCE_REVIEW_BYTES,65536),url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`director-source-review-${value.original.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
