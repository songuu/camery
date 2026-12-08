import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {EditorialHeaderSchema} from '@camery/ir/editorial-review';
import {QualityLaunchSourceSchema} from '@camery/ir/quality-launch';
import type {OutlineRunView} from '@camery/script/outline/http';
import {ScreenplayRecordReturnReferenceSchema} from './screenplay-record-navigation.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const Selection=QualityLaunchSourceSchema.transform((value,context)=>{if(value.kind==='outline')return value;context.addIssue({code:'custom',message:'Expected original Outline selection'});return z.NEVER;});
// Both return routes carry the same observed report metadata, with independent writing-record selectors.
export const OutlineRecordReturnReferenceSchema=ScreenplayRecordReturnReferenceSchema.omit({selection:true}).extend({reportKind:z.literal('quality'),selection:Selection});
export type OutlineRecordReturnReference=z.infer<typeof OutlineRecordReturnReferenceSchema>;
export interface OutlineRecordNavigation{readonly reference:OutlineRecordReturnReference;readonly sequence:number}

export function captureOutlineRecordReturnReference(input:unknown):OutlineRecordReturnReference{
  try{const value=OutlineRecordReturnReferenceSchema.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export function editorialOutlineRecordReference(input:unknown,cycle:1|2,subjectId:string):OutlineRecordReturnReference{
  let header:z.infer<typeof EditorialHeaderSchema>;try{header=EditorialHeaderSchema.parse(snapshotJson(input,983040,65536));}catch{throw new ApiError('BAD_RESPONSE');}
  const sources=header.sources.filter(source=>source.cycle===cycle);if(sources.length!==1)throw new ApiError('BAD_RESPONSE');
  const source=sources[0]!,pin=source.recordSelection;if(header.kind!=='quality'||source.kind!=='outline'||pin?.kind!=='outline')throw new ApiError('SOURCE_POLICY_MISSING');
  return captureOutlineRecordReturnReference({version:1,tenantId:header.tenantId,projectKey:header.projectKey,subjectId,reportKind:'quality',reportRunId:header.runId,reportRunDigest:header.runDigest,reportDigest:header.reportDigest,cycle,sourceDigest:source.digest,selection:pin,sourceStatus:'observed_editorial_source'});
}

/** A later review cannot replace the original candidate output referenced by an earlier quality report. */
export function outlineRecordReturnMatches(reference:OutlineRecordReturnReference,view:OutlineRunView):boolean{
  const pin=reference.selection;
  return view.runId===pin.runId&&view.runDigest===pin.expectedRunDigest&&view.candidate!==null&&view.candidate.digest===view.candidateDigest&&view.candidateDigest===pin.expectedCandidateDigest
    &&(view.review?.status??null)===view.reviewStatus&&(view.review===null||view.review.candidateDigest===view.candidateDigest)
    &&(pin.variant==='candidate'||view.review?.status==='reviewed'&&view.review.digest===pin.expectedReviewDigest);
}
