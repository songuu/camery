import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {AppearanceRecognitionOutputSchema,APPEARANCE_RECOGNITION_OUTPUT_BYTES} from '@camery/ir/appearance-recognition';
import {matchAppearanceRecognitionEvidence} from '@camery/ir/appearance-recognition-evidence';
import {AppearanceRecognitionLaunchReceiptSchema,type AppearanceRecognitionLaunchReceipt} from '@camery/ir/appearance-recognition-run';
import {AppearanceRecognitionProgressSchema} from '@camery/ir/appearance-recognition-read';
import {AppearanceRecognitionReviewCommandSchema,AppearanceRecognitionReviewReceiptSchema,compileAppearanceRecognitionReview,AppearanceRecognitionReviewError,APPEARANCE_REVIEW_RECEIPT_BYTES,type AppearanceRecognitionReviewPlan} from '@camery/ir/appearance-recognition-review';
import {ApiClient,ApiError} from './api.js';
import {captureAppearanceRecognitionPending,captureAppearanceRecognitionLaunch,captureAppearanceRecognitionProgress,captureAppearanceRecognitionResult,type AppearanceRecognitionPending} from './appearance-recognition-pending.js';
import {freezeScreenplayPreparation,screenplayPreparationHash as hash} from './screenplay-prepare-pending.js';

export const APPEARANCE_REVIEW_SOURCE_BYTES=3_670_016,APPEARANCE_REVIEW_PENDING_BYTES=4_718_592,APPEARANCE_REVIEW_PENDING_FILE_BYTES=5_242_880;
const Source=z.strictObject({recognition:z.unknown(),launch:AppearanceRecognitionLaunchReceiptSchema,progress:AppearanceRecognitionProgressSchema,output:AppearanceRecognitionOutputSchema});
const Pending=z.strictObject({schema:z.literal('camery.appearance-review-pending/local-v1'),source:z.unknown(),command:AppearanceRecognitionReviewCommandSchema});
export type AppearanceReviewSource={recognition:AppearanceRecognitionPending;launch:z.infer<typeof AppearanceRecognitionLaunchReceiptSchema>;progress:z.infer<typeof AppearanceRecognitionProgressSchema>;output:z.infer<typeof AppearanceRecognitionOutputSchema>};
export type AppearanceReviewPending={schema:'camery.appearance-review-pending/local-v1';source:AppearanceReviewSource;command:z.infer<typeof AppearanceRecognitionReviewCommandSchema>};
export interface AppearanceReviewOffer{entry:AppearanceRecognitionPending;launch:AppearanceRecognitionLaunchReceipt}
function capture<S extends z.ZodType>(schema:S,input:unknown,bytes:number):z.infer<S>{try{return schema.parse(snapshotJson(input,bytes,65536));}catch(problem){throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}}
async function digest(input:unknown){try{return await hash(input);}catch{throw new ApiError('HASH_FAILED');}}
export function compilePendingAppearanceReview(entry:AppearanceReviewPending):AppearanceRecognitionReviewPlan{
  try{return compileAppearanceRecognitionReview(entry.source.recognition.source,entry.source.output,entry.source.progress.result!.generatedDigest,entry.command);}
  catch(problem){if(problem instanceof AppearanceRecognitionReviewError)throw new ApiError(problem.code==='CONFLICT'?'CONFLICT':'INVALID_REQUEST');throw problem;}
}
/** Local hashes establish original integrity only. Restoring must obtain actual server records again. */
export async function captureAppearanceReviewSource(input:unknown):Promise<AppearanceReviewSource>{
  const raw=capture(Source,input,APPEARANCE_REVIEW_SOURCE_BYTES),recognition=await captureAppearanceRecognitionPending(raw.recognition),launch=await captureAppearanceRecognitionLaunch(raw.launch,recognition),progress=await captureAppearanceRecognitionProgress(raw.progress,recognition,launch),output=capture(AppearanceRecognitionOutputSchema,raw.output,APPEARANCE_RECOGNITION_OUTPUT_BYTES),result=progress.result;
  if(progress.task.status!=='succeeded'||progress.task.workflowResult!=='awaiting_review'||Object.values(progress.steps).some(status=>status!=='completed')||!result||output.contextDigest!==recognition.source.contextDigest||output.observations.length!==result.observationCount||output.coverage.length!==result.sceneCoverageCount||await digest(output)!==result.outputDigest)throw new ApiError('INVALID_REQUEST');
  try{matchAppearanceRecognitionEvidence(recognition.source.context,recognition.source.contextDigest,output);}catch{throw new ApiError('INVALID_REQUEST');}
  const value={recognition,launch,progress,output};freezeScreenplayPreparation(value);return value;
}
export async function captureAppearanceReviewPending(input:unknown):Promise<AppearanceReviewPending>{
  const raw=capture(Pending,input,APPEARANCE_REVIEW_PENDING_BYTES),source=await captureAppearanceReviewSource(raw.source),command=raw.command;
  if(JSON.stringify(command.reference)!==JSON.stringify(source.launch.reference)||command.expectedGeneratedDigest!==source.progress.result!.generatedDigest)throw new ApiError('INVALID_REQUEST');
  const value={schema:raw.schema,source,command};compilePendingAppearanceReview(value);freezeScreenplayPreparation(value);return value;
}
export async function readAppearanceReviewPending(bytes:Uint8Array):Promise<AppearanceReviewPending>{
  if(bytes.byteLength>APPEARANCE_REVIEW_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');let raw:unknown;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return captureAppearanceReviewPending(raw);
}
export async function exportAppearanceReviewPending(input:AppearanceReviewPending):Promise<void>{
  const entry=await captureAppearanceReviewPending(input),blob=new Blob([JSON.stringify(entry)],{type:'application/json;charset=utf-8'});if(blob.size>APPEARANCE_REVIEW_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`appearance-review-${entry.command.reviewId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
/** Content binding only. Mark an ACK accepted only after HTTP; native recovery may carry an unconfirmed historical copy. */
export async function captureAppearanceReviewReceipt(input:unknown,entry:AppearanceReviewPending){
  const value=capture(AppearanceRecognitionReviewReceiptSchema,input,APPEARANCE_REVIEW_RECEIPT_BYTES),plan=compilePendingAppearanceReview(entry),ref=entry.command.reference,{digest:bodyDigest,...body}=value;
  if(value.reviewId!==entry.command.reviewId||JSON.stringify(value.reference)!==JSON.stringify(ref)||value.generatedDigest!==plan.generatedDigest||value.sourceDigest!==plan.sourceDigest||value.contextDigest!==plan.contextDigest||value.reviewer.subjectId!==ref.subjectId||value.reviewer.authorId!==ref.authorId||value.state!==plan.state||JSON.stringify(value.counts)!==JSON.stringify(plan.counts)||value.commandDigest!==await digest(entry.command)||value.reviewDigest!==await digest({contractVersion:1,command:entry.command,plan,reviewer:value.reviewer,createdAt:value.createdAt})||bodyDigest!==await digest(body))throw new ApiError('BAD_RESPONSE');
  freezeScreenplayPreparation(value);return value;
}

/** Explicit complete read, never an automatic result repair. Every page remains on the original digest. */
export async function readAppearanceReviewSource(client:ApiClient,entryInput:AppearanceRecognitionPending,launchInput:AppearanceRecognitionLaunchReceipt,signal:AbortSignal):Promise<AppearanceReviewSource>{
  const recognition=await captureAppearanceRecognitionPending(entryInput),expectedLaunch=await captureAppearanceRecognitionLaunch(launchInput,recognition),s=recognition.source;
  signal.throwIfAborted();const launch=await captureAppearanceRecognitionLaunch(await client.readAppearanceRecognitionLaunch(s.projectKey,recognition.command,s.tenantId,s.subjectId,signal),recognition);if(launch.digest!==expectedLaunch.digest)throw new ApiError('BAD_RESPONSE');
  const progress=await captureAppearanceRecognitionProgress(await client.readAppearanceRecognitionProgress(s.projectKey,{reference:launch.reference},s.tenantId,s.subjectId,signal),recognition,launch),result=progress.result;
  if(!result||progress.task.status!=='succeeded'||progress.task.workflowResult!=='awaiting_review'||Object.values(progress.steps).some(status=>status!=='completed'))throw new ApiError('CONFLICT');
  const observations:AppearanceReviewSource['output']['observations']=[],coverage:AppearanceReviewSource['output']['coverage']=[];let model:string|undefined;
  for(const section of ['observations','coverage'] as const){
    const seen=new Set<string>();let cursor:string|undefined,read=0,pages=0;const total=section==='observations'?result.observationCount:result.sceneCoverageCount;
    for(;;){
      signal.throwIfAborted();if(++pages>total+1)throw new ApiError('BAD_RESPONSE');
      const raw=await client.readAppearanceRecognitionResult(s.projectKey,{reference:launch.reference,expectedGeneratedDigest:result.generatedDigest,section,limit:50,...(cursor?{cursor}:{})},s.tenantId,s.subjectId,signal),page=captureAppearanceRecognitionResult(raw,recognition,progress);
      if(page.section==='evidence'||page.section!==section)throw new ApiError('BAD_RESPONSE');const identity=JSON.stringify(page.model);if(model!==undefined&&model!==identity)throw new ApiError('BAD_RESPONSE');model=identity;
      read+=page.items.length;if(read>total||page.total!==total)throw new ApiError('BAD_RESPONSE');
      if(page.section==='observations')observations.push(...page.items);else coverage.push(...page.items.map(item=>({sceneId:item.sceneId,status:item.status,observationIds:item.observationIds})));
      if(page.nextCursor===null){if(read!==total)throw new ApiError('BAD_RESPONSE');break;}
      if(page.items.length===0||seen.has(page.nextCursor))throw new ApiError('BAD_RESPONSE');seen.add(page.nextCursor);cursor=page.nextCursor;
    }
  }
  signal.throwIfAborted();return captureAppearanceReviewSource({recognition,launch,progress,output:{version:1,contextDigest:s.contextDigest,observations,coverage}});
}
