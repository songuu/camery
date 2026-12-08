import type {z} from 'zod';
import type {WorkbenchDraftCandidateReceiptResultSchema,WorkbenchDraftCandidateSubmit} from '@camery/ir/workbench-draft-candidate';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError} from '../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../screenplay-prepare-pending.js';
import {savedDraftOwner} from './saved-draft.js';

export async function captureDraftSubmitReceipt(value:z.infer<typeof WorkbenchDraftCandidateReceiptResultSchema>,owner:ReturnType<typeof savedDraftOwner>,nativeProjectId:string,key:string,submit?:WorkbenchDraftCandidateSubmit){
  if(value.state==='unresolved'){if(value.key!==key)throw new ApiError('BAD_RESPONSE');return value;}
  const l=value.link,c=value.candidate;
  if(!c.managed||c.source.kind!=='manual')throw new ApiError('BAD_RESPONSE');
  if(!jsonEqual(l.ownerScope,owner)||l.target.projectId!==nativeProjectId||l.submit.applicationId!==key||submit&&!jsonEqual(l.submit,submit)||c.projectKey!==owner.projectId||c.candidateId!==l.candidateId||c.applicationId!==key||c.authorKey!==owner.authorId||c.scope.kind!=='project'||c.scope.id!==nativeProjectId||c.baseRevision!==l.submit.expectedSnapshotRevision||c.baseWriteVersion!==l.submit.expectedWriteVersion||!jsonEqual(c.authorDraft,l.origin))throw new ApiError('BAD_RESPONSE');
  let digest:string;try{digest=await screenplayPreparationHash({version:1,scope:{tenantId:owner.tenantId,projectId:owner.projectId},target:l.target,actor:{kind:'user',key:owner.authorId,id:c.authorId},action:'author-draft-submit',command:l.submit});}catch{throw new ApiError('HASH_FAILED');}if(l.commandDigest!==digest)throw new ApiError('BAD_RESPONSE');freezeScreenplayPreparation(value);return value;
}
