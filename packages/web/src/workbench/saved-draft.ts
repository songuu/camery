import {z} from 'zod';
import {WorkbenchDraftSchema,WorkbenchDraftPutSchema,WorkbenchDraftReceiptSchema,WorkbenchDraftOwnerSchema,WORKBENCH_DRAFT_COMMAND_BYTES,WORKBENCH_DRAFT_RECORD_BYTES,WORKBENCH_DRAFT_BUDGET_ISSUE,type WorkbenchDraftPut} from '@camery/ir/workbench-draft';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from '../api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from '../screenplay-prepare-pending.js';

export type DraftReaderIdentity={tenantId:string;userId:string};
export function savedDraftOwner(projectId:string,identity:DraftReaderIdentity){const value=WorkbenchDraftOwnerSchema.safeParse({tenantId:identity.tenantId,projectId,authorId:identity.userId});if(!value.success)throw new ApiError('INVALID_REQUEST');return value.data;}
export const boundedSavedDraft=<S extends z.ZodType>(schema:S)=>z.unknown().transform((input,ctx)=>{try{return snapshotJson(input,WORKBENCH_DRAFT_RECORD_BYTES+65536,65536);}catch{ctx.addIssue({code:'custom',message:'Complete saved draft response limit'});return z.NEVER;}}).pipe(schema);
export function captureDraftSaveCommand(input:unknown):WorkbenchDraftPut{
  try{const value=WorkbenchDraftPutSchema.safeParse(snapshotJson(input,WORKBENCH_DRAFT_COMMAND_BYTES,65536));if(value.success){freezeScreenplayPreparation(value.data);return value.data;}throw new ApiError(value.error.issues.some(row=>row.code==='too_big'||row.message===WORKBENCH_DRAFT_BUDGET_ISSUE)?'INPUT_LIMIT':'INVALID_REQUEST');}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
export async function captureSavedDraft(input:unknown,owner:ReturnType<typeof savedDraftOwner>,draftId?:string){
  const parsed=boundedSavedDraft(WorkbenchDraftSchema).safeParse(input);if(!parsed.success||!jsonEqual(parsed.data.ownerScope,owner)||draftId!==undefined&&parsed.data.draftId!==draftId)throw new ApiError('BAD_RESPONSE');const value=parsed.data;
  let digest:string;try{digest=await screenplayPreparationHash(value.body);}catch{throw new ApiError('HASH_FAILED');}if(digest!==value.bodyDigest)throw new ApiError('BAD_RESPONSE');freezeScreenplayPreparation(value);return value;
}
export async function captureSavedDraftReceipt(input:unknown,owner:ReturnType<typeof savedDraftOwner>,original?:{draftId:string;requestKey:string;command:WorkbenchDraftPut}){
  const parsed=boundedSavedDraft(WorkbenchDraftReceiptSchema).safeParse(input);if(!parsed.success)throw new ApiError('BAD_RESPONSE');const value=parsed.data,draft=await captureSavedDraft(value.draft,owner,original?.draftId);
  if(original){const {expectedDraftRevision,...content}=original.command,actual={kind:draft.kind,contextRef:draft.contextRef,base:draft.base,baseRevisions:draft.baseRevisions,body:draft.body,...(draft.supersedesDraftId===undefined?{}:{supersedesDraftId:draft.supersedesDraftId}),...(draft.copySource===undefined?{}:{copySource:draft.copySource}),...(draft.kind==='content'&&draft.origin?{origin:draft.origin}:{})};if(value.requestKey!==original.requestKey||draft.draftRevision!==(expectedDraftRevision===null?'1':(BigInt(expectedDraftRevision)+1n).toString())||!jsonEqual(content,actual))throw new ApiError('BAD_RESPONSE');let digest:string;try{digest=await screenplayPreparationHash({operation:'draft_put',scope:{ownerScope:owner,target:draft.target},draftId:draft.draftId,command:original.command});}catch{throw new ApiError('HASH_FAILED');}if(digest!==value.requestDigest)throw new ApiError('BAD_RESPONSE');}
  freezeScreenplayPreparation(value);return value;
}
