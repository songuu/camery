import {z} from 'zod';
import {WorkbenchDraftSchema,WORKBENCH_DRAFT_RECORD_BYTES,type WorkbenchDraft} from '@camery/ir/workbench-draft';
import {WorkbenchDraftKeySchema} from '@camery/ir/workbench-author-types';
import {WorkbenchDraftLifecycleOperationSchema,WorkbenchDraftLifecycleCommandSchema,WorkbenchDraftLifecycleReceiptSchema,WORKBENCH_DRAFT_LIFECYCLE_BYTES,type WorkbenchDraftLifecycleOperation} from '@camery/ir/workbench-draft-lifecycle';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError} from '../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../screenplay-prepare-pending.js';
import {savedDraftOwner,captureSavedDraft} from './saved-draft.js';

export const DRAFT_LIFECYCLE_PENDING_BYTES=WORKBENCH_DRAFT_RECORD_BYTES+8192;
const Pending=z.strictObject({schema:z.literal('camery.workbench-draft-lifecycle/local-v1'),scope:z.strictObject({tenantId:WorkbenchDraftKeySchema,userId:WorkbenchDraftKeySchema,projectId:WorkbenchDraftKeySchema}),operation:WorkbenchDraftLifecycleOperationSchema,requestKey:WorkbenchDraftKeySchema,command:WorkbenchDraftLifecycleCommandSchema,draft:WorkbenchDraftSchema}).refine(value=>value.scope.tenantId===value.draft.ownerScope.tenantId&&value.scope.userId===value.draft.ownerScope.authorId&&value.scope.projectId===value.draft.ownerScope.projectId&&value.command.expectedDraftRevision===value.draft.draftRevision&&value.command.bodyDigest===value.draft.bodyDigest&&(value.operation!=='draft_archive'||value.draft.archivedAt===null));
export type DraftLifecyclePending=z.infer<typeof Pending>;
export function captureDraftLifecyclePending(input:unknown):DraftLifecyclePending{try{const value=Pending.parse(snapshotJson(input,DRAFT_LIFECYCLE_PENDING_BYTES,65536));freezeScreenplayPreparation(value);return value;}catch(problem){throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}}
export function lifecycleCommand(draft:WorkbenchDraft){return {expectedDraftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest};}
export async function captureDraftLifecycleReceipt(input:unknown,owner:ReturnType<typeof savedDraftOwner>,original?:DraftLifecyclePending){
  let raw:unknown;try{raw=snapshotJson(input,WORKBENCH_DRAFT_LIFECYCLE_BYTES,65536);}catch{throw new ApiError('BAD_RESPONSE');}const parsed=WorkbenchDraftLifecycleReceiptSchema.safeParse(raw);if(!parsed.success)throw new ApiError('BAD_RESPONSE');const value=parsed.data,scope=value.operation==='draft_archive'?value.draft.ownerScope:value.ownerScope,target=value.operation==='draft_archive'?value.draft.target:value.target,draftId=value.operation==='draft_archive'?value.draft.draftId:value.draftId;if(!jsonEqual(scope,owner))throw new ApiError('BAD_RESPONSE');
  if(value.operation==='draft_archive')await captureSavedDraft(value.draft,owner,draftId);
  if(original){const d=original.draft;if(value.operation!==original.operation||value.requestKey!==original.requestKey||draftId!==d.draftId||!jsonEqual(target,d.target))throw new ApiError('BAD_RESPONSE');
    if(value.operation==='draft_archive'){if(value.draft.draftRevision!==(BigInt(original.command.expectedDraftRevision)+1n).toString()||value.draft.updatedAt!==value.draft.archivedAt||value.draft.updatedAt<d.updatedAt||!jsonEqual(value.draft,{...d,draftRevision:value.draft.draftRevision,updatedAt:value.draft.updatedAt,archivedAt:value.draft.archivedAt}))throw new ApiError('BAD_RESPONSE');}
    else if(value.deletedDraftRevision!==original.command.expectedDraftRevision||value.bodyDigest!==original.command.bodyDigest||value.deletedAt<d.updatedAt)throw new ApiError('BAD_RESPONSE');
    let digest:string;try{digest=await screenplayPreparationHash({operation:original.operation,scope:{ownerScope:owner,target:d.target},draftId:d.draftId,command:original.command});}catch{throw new ApiError('HASH_FAILED');}if(value.requestDigest!==digest)throw new ApiError('BAD_RESPONSE');
  }
  freezeScreenplayPreparation(value);return value;
}
export function exportDraftLifecyclePending(input:DraftLifecyclePending){const value=captureDraftLifecyclePending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`${value.operation}-${value.draft.draftId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
export async function readDraftLifecyclePending(file:File){if(file.size>DRAFT_LIFECYCLE_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureDraftLifecyclePending(input);await captureSavedDraft(value.draft,savedDraftOwner(value.scope.projectId,value.scope),value.draft.draftId);return value;}
export const lifecycleLabel=(operation:WorkbenchDraftLifecycleOperation)=>operation==='draft_archive'?'归档':'删除';
