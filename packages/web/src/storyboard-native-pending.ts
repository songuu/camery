import {z} from 'zod';
import {StableId} from '@camery/ir';
import {StoryboardEditableObjectSchema,StoryboardNativePrepareCommandSchema} from '@camery/ir/storyboard-native-prepare';
import {storyboardCandidateMatches,storyboardEditId,jsonEqual} from '@camery/ir/storyboard-native-match';
import {WorkbenchStateSchema,WorkbenchCandidateDetailSchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const STORYBOARD_PENDING_BYTES=3_145_728;
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const PendingSchema=z.strictObject({schema:z.literal('camery.storyboard-native-pending/local-v1'),scope:z.strictObject({tenantId:Id,userId:Id,projectId:Id}),actorId:StableId,baseline:WorkbenchStateSchema,command:StoryboardNativePrepareCommandSchema,originals:z.array(StoryboardEditableObjectSchema.nullable()).min(1).max(128)})
  .refine(value=>{
    const {baseline:b,command:c}=value;if(b.schemaVersion!=='0.9.0-draft'||b.projectKey!==value.scope.projectId||b.actorId!==value.actorId||b.projectId!==c.expectedProjectId||b.snapshotRevision!==c.expectedSnapshotRevision||b.writeVersion!==c.expectedWriteVersion||value.originals.length!==c.edits.length||new Set(c.edits.map(storyboardEditId)).size!==c.edits.length)return false;
    return c.edits.every((edit,index)=>{const before=value.originals[index];if(edit.change.kind==='create')return before===null&&edit.change.value.version===1;if(!before||before.collection!==edit.collection||before.value.id!==storyboardEditId(edit))return false;return before.value.version===(edit.change.kind==='remove'?edit.change.target.version:edit.change.expectedVersion)&& (edit.change.kind!=='revise'||edit.change.value.version===edit.change.expectedVersion);});
  },{message:'Complete original storyboard edits, bodies and baseline binding'});
export type StoryboardPending=z.infer<typeof PendingSchema>;
export type StoryboardEditableObject=z.infer<typeof StoryboardEditableObjectSchema>;
export function captureStoryboardPending(input:unknown):StoryboardPending{
  try{const value=PendingSchema.parse(snapshotJson(input,STORYBOARD_PENDING_BYTES,65536));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export async function readStoryboardPending(bytes:Uint8Array):Promise<StoryboardPending>{
  if(bytes.byteLength>STORYBOARD_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureStoryboardPending(input);
}
export function exportStoryboardPending(input:StoryboardPending):void{
  const value=captureStoryboardPending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`storyboard-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
export function captureStoryboardCandidate(input:unknown,entry:StoryboardPending):WorkbenchCandidateDetail{
  try{const value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536));if(value.projectKey!==entry.scope.projectId||value.authorKey!==entry.scope.userId||value.authorId!==entry.actorId||!storyboardCandidateMatches(entry.command,value))throw new ApiError('BAD_RESPONSE');
    for(const d of value.differences){const at=entry.command.edits.findIndex(edit=>edit.collection===d.collection&&storyboardEditId(edit)===d.id);if(at<0||!jsonEqual(d.before,entry.originals[at]?.value??null))throw new ApiError('BAD_RESPONSE');}return value;
  }catch{throw new ApiError('BAD_RESPONSE');}
}
