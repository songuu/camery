import type {WorkbenchCompensationDraftCreate} from '@camery/ir/workbench-compensation';
import {ApiError} from '../../api.js';
import {captureDraftSaveCommand,captureSavedDraft,captureSavedDraftReceipt,savedDraftOwner} from '../saved-draft.js';
import {WorkbenchDraftReceiptSchema} from '@camery/ir/workbench-draft';
import {boundedSavedDraft} from '../saved-draft.js';
import {compensationDraftMatchesCreation} from './compensation-source.js';

/** Shared by creation ACK and read-only recovery of the same original draft_put receipt. */
export async function captureCompensationDraftReceipt(input:unknown,owner:ReturnType<typeof savedDraftOwner>,candidateId:string,expected:WorkbenchCompensationDraftCreate){
  const parsed=boundedSavedDraft(WorkbenchDraftReceiptSchema).safeParse(input);if(!parsed.success)throw new ApiError('BAD_RESPONSE');const receipt=parsed.data,draft=await captureSavedDraft(receipt.draft,owner,expected.draftId);
  if(draft.kind!=='content'||!draft.origin||!compensationDraftMatchesCreation(draft,candidateId,expected))throw new ApiError('BAD_RESPONSE');
  const command=captureDraftSaveCommand({kind:draft.kind,expectedDraftRevision:null,contextRef:draft.contextRef,base:draft.base,baseRevisions:draft.baseRevisions,body:draft.body,origin:draft.origin});
  return captureSavedDraftReceipt(receipt,owner,{draftId:expected.draftId,requestKey:expected.requestKey,command});
}
