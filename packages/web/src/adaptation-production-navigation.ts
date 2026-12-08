import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {ADAPTATION_PRODUCTION_READ_BYTES,AdaptationProductionRecordSchema} from '@camery/ir/adaptation-production';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import type {BibleRunView} from '@camery/bible/http';
import type {OutlineRunView} from '@camery/script/outline/http';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const Base=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,productionId:IntakeIdSchema,intentDigest:Hash,productionRecordDigest:Hash,
  runId:IntakeIdSchema,runDigest:Hash,candidateDigest:Hash.nullable(),reviewDigest:Hash.nullable(),sourceStatus:z.literal('observed_adaptation_run')});
const Source=z.strictObject({documentId:IntakeIdSchema,kind:z.enum(['novel','script']),revision:Revision,sourceDigest:Hash});
const BibleReference=Base.extend({kind:z.literal('bible'),source:Source});
const OutlineReference=Base.extend({kind:z.literal('outline'),brief:z.strictObject({briefId:IntakeIdSchema,revision:Revision,digest:Hash}),bible:z.strictObject({runId:IntakeIdSchema,runDigest:Hash,documentId:IntakeIdSchema,revision:Revision,sourceDigest:Hash,reviewDigest:Hash})});
export const AdaptationProductionRunReferenceSchema=z.discriminatedUnion('kind',[BibleReference,OutlineReference]).refine(value=>value.reviewDigest===null||value.candidateDigest!==null);
export type AdaptationProductionRunReference=z.infer<typeof AdaptationProductionRunReferenceSchema>;
export interface AdaptationProductionRunNavigation{readonly reference:AdaptationProductionRunReference;readonly sequence:number}
export type AdaptationProductionLocatedRun={readonly kind:'bible';readonly view:BibleRunView}|{readonly kind:'outline';readonly view:OutlineRunView};
export function captureAdaptationProductionRunReference(input:unknown):AdaptationProductionRunReference{
  try{const value=AdaptationProductionRunReferenceSchema.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
/** A planned stable ID is not evidence of an existing run; only a loaded actual digest opens the handoff. */
export function adaptationProductionRunReference(input:unknown,kind:'bible'|'outline'):AdaptationProductionRunReference{
  let record:z.infer<typeof AdaptationProductionRecordSchema>;
  try{record=AdaptationProductionRecordSchema.parse(snapshotJson(input,ADAPTATION_PRODUCTION_READ_BYTES));}catch{throw new ApiError('BAD_RESPONSE');}
  const runDigest=kind==='bible'?record.bibleRunDigest:record.outlineRunDigest;if(!runDigest)throw new ApiError('INVALID_REQUEST');
  const common={version:1,tenantId:record.tenantId,projectKey:record.projectKey,subjectId:record.subjectId,productionId:record.productionId,intentDigest:record.intentDigest,productionRecordDigest:record.recordDigest,runDigest,sourceStatus:'observed_adaptation_run'};
  if(kind==='bible')return captureAdaptationProductionRunReference({...common,kind,runId:record.bibleRunId,candidateDigest:record.bibleCandidateDigest,reviewDigest:record.bibleReviewDigest,source:record.source});
  if(!record.bibleRunDigest||!record.bibleReviewDigest)throw new ApiError('INVALID_REQUEST');
  return captureAdaptationProductionRunReference({...common,kind,runId:record.outlineRunId,candidateDigest:record.outlineCandidateDigest,reviewDigest:record.outlineReviewDigest,brief:record.outlineBrief,
    bible:{runId:record.bibleRunId,runDigest:record.bibleRunDigest,documentId:record.source.documentId,revision:record.source.revision,sourceDigest:record.source.sourceDigest,reviewDigest:record.bibleReviewDigest}});
}
/** Null is an earlier observation, not a promise that a candidate/review still does not exist. */
function observedDigestsMatch(reference:AdaptationProductionRunReference,view:{candidateDigest:string|null;candidate:{digest:string}|null;reviewStatus:string|null;review:{status:string;digest:string}|null}){
  return (view.candidate?.digest??null)===view.candidateDigest&&(view.review?.status??null)===view.reviewStatus
    &&(view.review===null||view.candidate!==null)
    &&(reference.candidateDigest===null||reference.candidateDigest===view.candidateDigest)
    &&(reference.reviewDigest===null||reference.reviewDigest===view.review?.digest);
}
export function adaptationBibleRunMatches(reference:AdaptationProductionRunReference,view:BibleRunView):boolean{
  return reference.kind==='bible'&&view.runId===reference.runId&&view.runDigest===reference.runDigest
    &&view.source.documentId===reference.source.documentId&&view.source.kind===reference.source.kind&&view.source.revision===reference.source.revision&&view.source.sourceDigest===reference.source.sourceDigest
    &&observedDigestsMatch(reference,view);
}
export function adaptationOutlineRunMatches(reference:AdaptationProductionRunReference,view:OutlineRunView):boolean{
  if(reference.kind!=='outline'||view.runId!==reference.runId||view.runDigest!==reference.runDigest||view.briefId!==reference.brief.briefId||view.briefRevision!==reference.brief.revision||view.brief.briefId!==reference.brief.briefId||view.brief.revision!==reference.brief.revision||view.brief.digest!==reference.brief.digest)return false;
  const source=view.source.descriptor,bible=reference.bible;
  return source.kind==='bible'&&source.runId===bible.runId&&source.runDigest===bible.runDigest&&source.documentId===bible.documentId&&source.revision===bible.revision&&source.sourceDigest===bible.sourceDigest&&source.reviewDigest===bible.reviewDigest&&(view.review===null||view.review.candidateDigest===view.candidateDigest)&&observedDigestsMatch(reference,view);
}
