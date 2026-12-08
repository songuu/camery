import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {EditorialHeaderSchema,EditorialKindSchema} from '@camery/ir/editorial-review';
import {ComplianceLaunchSourceSchema} from '@camery/ir/compliance-launch';
import type {ScreenplayRecordsHeader} from '@camery/ir/screenplay-records';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const ScreenplayRecordReturnReferenceSchema=z.strictObject({version:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,reportKind:EditorialKindSchema,reportRunId:IntakeIdSchema,reportRunDigest:hash,reportDigest:hash,cycle:z.union([z.literal(1),z.literal(2)]),sourceDigest:hash,selection:ComplianceLaunchSourceSchema,sourceStatus:z.literal('observed_editorial_source')});
export type ScreenplayRecordReturnReference=z.infer<typeof ScreenplayRecordReturnReferenceSchema>;
export interface ScreenplayRecordNavigation{readonly reference:ScreenplayRecordReturnReference;readonly sequence:number}

export function captureScreenplayRecordReturnReference(input:unknown):ScreenplayRecordReturnReference{
  try{const value=ScreenplayRecordReturnReferenceSchema.parse(snapshotJson(input,8192));freezeScreenplayPreparation(value);return value;}
  catch{throw new ApiError('INVALID_REQUEST');}
}

/** Return addresses come from the original report selection, never from a subject episode ID or current head. */
export function editorialScreenplayRecordReference(input:unknown,cycle:1|2,subjectId:string):ScreenplayRecordReturnReference{
  let header:z.infer<typeof EditorialHeaderSchema>;
  try{header=EditorialHeaderSchema.parse(snapshotJson(input,983040,65536));}catch{throw new ApiError('BAD_RESPONSE');}
  const sources=header.sources.filter(source=>source.cycle===cycle);if(sources.length!==1)throw new ApiError('BAD_RESPONSE');
  const source=sources[0]!,pin=source.recordSelection;
  if(source.kind!=='screenplay'||pin?.kind!=='screenplay')throw new ApiError('SOURCE_POLICY_MISSING');
  return captureScreenplayRecordReturnReference({version:1,tenantId:header.tenantId,projectKey:header.projectKey,subjectId,reportKind:header.kind,reportRunId:header.runId,reportRunDigest:header.runDigest,reportDigest:header.reportDigest,cycle,sourceDigest:source.digest,selection:{candidateId:pin.candidateId,variant:pin.variant,expectedPreparationDigest:pin.expectedPreparationDigest,expectedReviewDigest:pin.expectedReviewDigest},sourceStatus:'observed_editorial_source'});
}

/** A later human review must not prevent reading the original candidate variant used by an earlier report. */
export function screenplayRecordReturnMatches(reference:ScreenplayRecordReturnReference,header:ScreenplayRecordsHeader):boolean{
  const pin=reference.selection;
  return header.tenantId===reference.tenantId&&header.projectKey===reference.projectKey&&header.candidateId===pin.candidateId&&header.variant===pin.variant&&header.preparationDigest===pin.expectedPreparationDigest
    &&(pin.variant==='candidate'||header.review?.digest===pin.expectedReviewDigest);
}
