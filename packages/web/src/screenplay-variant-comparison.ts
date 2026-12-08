import {ScreenplayRecordsHeaderSchema,type ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {ScreenplayDraftSchema,SCREENPLAY_DRAFT_BYTES,type ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError,type ApiClient} from './api.js';
import {readScreenplayOutputRecord} from './screenplay-output-read.js';
import {compareLoadedJsonFields,MAX_LOCAL_FIELD_PAIR_BYTES,type CandidateFieldComparison} from './shared-candidate-field-diff.js';

type Reader=Pick<ApiClient,'screenplayRecordsHeader'|'screenplayRecordsPage'|'screenplayRecordsValue'>;
export interface ScreenplayVariantComparison{candidate:ScreenplayRecordsHeader;reviewed:ScreenplayRecordsHeader;candidateDraft:ScreenplayDraft;reviewedDraft:ScreenplayDraft;fields:CandidateFieldComparison}
function captureHeader(input:unknown):ScreenplayRecordsHeader{try{return ScreenplayRecordsHeaderSchema.parse(snapshotJson(input,983040,65536));}catch{throw new ApiError('BAD_RESPONSE');}}
function sameOrigin(left:ScreenplayRecordsHeader,right:ScreenplayRecordsHeader):boolean{
  return left.tenantId===right.tenantId&&left.projectKey===right.projectKey&&left.candidateId===right.candidateId&&left.preparationDigest===right.preparationDigest&&left.candidateDigest===right.candidateDigest&&left.contextDigest===right.contextDigest&&left.nativeProjectId===right.nativeProjectId&&left.sourceSnapshotRevision===right.sourceSnapshotRevision&&left.sourcePackageDigest===right.sourcePackageDigest&&left.episode.id===right.episode.id&&left.episode.number===right.episode.number&&left.episode.title===right.episode.title&&left.episode.targetSeconds===right.episode.targetSeconds&&left.speechProfile.id===right.speechProfile.id&&left.speechProfile.version===right.speechProfile.version&&left.createdAt===right.createdAt&&left.review!==null&&right.review!==null&&left.review.digest===right.review.digest&&left.review.actorId===right.review.actorId&&left.review.at===right.review.at;
}
function draftFrom(output:Record<string,unknown>,header:ScreenplayRecordsHeader):ScreenplayDraft{
  let draft:ScreenplayDraft;try{draft=ScreenplayDraftSchema.parse(snapshotJson(output['draft'],SCREENPLAY_DRAFT_BYTES,65536));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
  if(draft.episodeId!==header.episode.id||draft.title!==header.draftTitle||draft.scenes.length!==header.counts.scenes||draft.scenes.reduce((sum,scene)=>sum+scene.beats.length,0)!==header.counts.beats||draft.scenes.reduce((sum,scene)=>sum+scene.beats.reduce((total,beat)=>total+beat.lines.length,0),0)!==header.counts.lines)throw new ApiError('BAD_RESPONSE');return draft;
}
/** Both variants belong to one stored preparation and review; no current-head or native adoption is inferred. */
export async function readScreenplayVariantComparison(client:Reader,projectId:string,tenantId:string,input:ScreenplayRecordsHeader,signal:AbortSignal,isCurrent:()=>boolean):Promise<ScreenplayVariantComparison>{
  const active=()=>{if(signal.aborted||!isCurrent())throw new ApiError('CANCELLED');};active();const selected=captureHeader(input);
  if(selected.tenantId!==tenantId||selected.projectKey!==projectId||selected.review===null)throw new ApiError('INVALID_REQUEST');
  const headers=async()=>{
    const [candidateRaw,reviewedRaw]=await Promise.all([client.screenplayRecordsHeader(projectId,{candidateId:selected.candidateId,variant:'candidate'},tenantId,signal),client.screenplayRecordsHeader(projectId,{candidateId:selected.candidateId,variant:'reviewed'},tenantId,signal)]);active();
    const candidate=captureHeader(candidateRaw),reviewed=captureHeader(reviewedRaw);
    if(candidate.variant!=='candidate'||reviewed.variant!=='reviewed'||!sameOrigin(candidate,reviewed)||!sameOrigin(candidate,selected)||candidate.outputDigest!==candidate.candidateDigest||candidate.baseCurrentness!==reviewed.baseCurrentness||(selected.variant==='candidate'?candidate:reviewed).reportDigest!==selected.reportDigest)throw new ApiError('CONFLICT');
    return {candidate,reviewed};
  };
  const initial=await headers();active();
  const [candidateOutput,reviewedOutput]=await Promise.all([readScreenplayOutputRecord(client,projectId,tenantId,initial.candidate,signal,isCurrent),readScreenplayOutputRecord(client,projectId,tenantId,initial.reviewed,signal,isCurrent)]);active();
  const candidateDraft=draftFrom(candidateOutput,initial.candidate),reviewedDraft=draftFrom(reviewedOutput,initial.reviewed),final=await headers();active();
  if(final.candidate.reportDigest!==initial.candidate.reportDigest||final.reviewed.reportDigest!==initial.reviewed.reportDigest||final.candidate.outputDigest!==initial.candidate.outputDigest||final.reviewed.outputDigest!==initial.reviewed.outputDigest)throw new ApiError('CONFLICT');
  const fields=compareLoadedJsonFields({present:true,value:candidateDraft},{present:true,value:reviewedDraft},MAX_LOCAL_FIELD_PAIR_BYTES);active();
  return {...initial,candidateDraft,reviewedDraft,fields};
}
