import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {WorkbenchAgentStartCommandSchema,WORKBENCH_AGENT_TASK_BYTES,type WorkbenchAgentStartCommand} from '@camery/ir/workbench-agent-task';
import {WorkbenchAgentCommentContextSchema,type WorkbenchAgentCommentContext} from '@camery/ir/workbench-agent-comment';
import {freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {WorkbenchAgentLocalScopeSchema,type WorkbenchAgentLocalScope} from './task-scope.js';
import {commentMatchesWorkbenchSource} from './comment-handoff.js';
export {WorkbenchAgentLocalScopeSchema,workbenchAgentScopeKey,type WorkbenchAgentLocalScope} from './task-scope.js';

export const WORKBENCH_AGENT_LOCAL_BYTES=131072;
export const WorkbenchAgentLocalDraftSchema=z.strictObject({schema:z.literal('camery.workbench-agent-draft/local-v1'),scope:WorkbenchAgentLocalScopeSchema,query:WorkbenchAgentStartCommandSchema.shape.query,projectionDigest:WorkbenchAgentStartCommandSchema.shape.projectionDigest,shots:WorkbenchAgentStartCommandSchema.shape.shots,instruction:z.string().max(16000).refine(value=>value.isWellFormed()&&!value.includes('\0'))}).refine(value=>new Set(value.shots.map(row=>row.id)).size===value.shots.length);
export const WorkbenchAgentLocalPendingSchema=z.strictObject({schema:z.literal('camery.workbench-agent-pending/local-v1'),scope:WorkbenchAgentLocalScopeSchema,command:WorkbenchAgentStartCommandSchema}).refine(value=>value.command.comment===undefined);
export const WorkbenchAgentCommentDraftSchema=z.strictObject({...WorkbenchAgentLocalDraftSchema.shape,schema:z.literal('camery.workbench-agent-draft/local-v2'),comment:WorkbenchAgentCommentContextSchema}).refine(value=>new Set(value.shots.map(row=>row.id)).size===value.shots.length);
export const WorkbenchAgentCommentPendingSchema=z.strictObject({schema:z.literal('camery.workbench-agent-pending/local-v2'),scope:WorkbenchAgentLocalScopeSchema,command:WorkbenchAgentStartCommandSchema.safeExtend({comment:WorkbenchAgentCommentContextSchema})});
export const WorkbenchAgentLocalSchema=z.discriminatedUnion('schema',[WorkbenchAgentLocalDraftSchema,WorkbenchAgentLocalPendingSchema,WorkbenchAgentCommentDraftSchema,WorkbenchAgentCommentPendingSchema]);
export type WorkbenchAgentLocal=z.infer<typeof WorkbenchAgentLocalSchema>;
export type WorkbenchAgentLocalPending=z.infer<typeof WorkbenchAgentLocalPendingSchema>|z.infer<typeof WorkbenchAgentCommentPendingSchema>;
export function isWorkbenchAgentDraft(value:WorkbenchAgentLocal):value is z.infer<typeof WorkbenchAgentLocalDraftSchema>|z.infer<typeof WorkbenchAgentCommentDraftSchema>{return !('command'in value);}
export function captureWorkbenchAgentLocal(input:unknown):WorkbenchAgentLocal{const value=WorkbenchAgentLocalSchema.parse(snapshotJson(input,WORKBENCH_AGENT_LOCAL_BYTES,65536));if('command'in value)snapshotJson(value.command,WORKBENCH_AGENT_TASK_BYTES,65536);freezeScreenplayPreparation(value);return value;}
/** Only the complete native projection supplies the baseline; local field patches and visible row labels are not source material. */
export function createWorkbenchAgentDraft(scope:WorkbenchAgentLocalScope,projection:StoryboardWorkbench,shots:readonly {id:string;version:number}[],comment?:WorkbenchAgentCommentContext){
  if(projection.rhythm.source.projectKey!==scope.projectId||shots.some(pin=>!projection.rhythm.source.shots.some(shot=>shot.id===pin.id&&shot.version===pin.version)))throw new Error('WORKBENCH_AGENT_SOURCE');
  if(comment&&!commentMatchesWorkbenchSource(comment,projection,shots))throw new Error('WORKBENCH_AGENT_COMMENT_SOURCE');
  return captureWorkbenchAgentLocal({schema:comment?'camery.workbench-agent-draft/local-v2':'camery.workbench-agent-draft/local-v1',scope,query:projection.rhythm.query,projectionDigest:projection.digest,shots,instruction:comment?'按所附 @Agent 评论提出镜头字段改动，保留现有镜头身份与场次。':'',...(comment?{comment}:{})});
}
export function freezeWorkbenchAgentDraft(value:WorkbenchAgentLocal,applicationId:string,availableAt:string):WorkbenchAgentLocalPending{
  if(!isWorkbenchAgentDraft(value))throw new Error('WORKBENCH_AGENT_ALREADY_FIXED');const comment='comment'in value?value.comment:null;
  const pending=captureWorkbenchAgentLocal({schema:comment?'camery.workbench-agent-pending/local-v2':'camery.workbench-agent-pending/local-v1',scope:value.scope,command:{applicationId,availableAt,instruction:value.instruction,query:value.query,projectionDigest:value.projectionDigest,shots:value.shots,...(comment?{comment}:{})}});
  if(isWorkbenchAgentDraft(pending))throw new Error('WORKBENCH_AGENT_PENDING_SCHEMA');return pending;
}
export async function readWorkbenchAgentLocal(file:File){
  if(file.size>WORKBENCH_AGENT_LOCAL_BYTES)throw new Error('WORKBENCH_AGENT_FILE_LIMIT');
  const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>WORKBENCH_AGENT_LOCAL_BYTES)throw new Error('WORKBENCH_AGENT_FILE_LIMIT');
  return captureWorkbenchAgentLocal(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
export function exportWorkbenchAgentLocal(input:WorkbenchAgentLocal){
  const value=captureWorkbenchAgentLocal(input),key='command'in value?value.command.applicationId:'draft',url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`workbench-agent-${key}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
export function workbenchAgentCommand(value:WorkbenchAgentLocal):WorkbenchAgentStartCommand|null{return 'command'in value?value.command:null;}
