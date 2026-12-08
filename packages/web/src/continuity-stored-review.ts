import {z} from 'zod';
import {ContinuityCandidateSchema,ContinuityIssueSchema,CONTINUITY_CANDIDATE_BYTES} from '@camery/script/continuity/contracts';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {captureContinuityDraftForReading,captureContinuityLedgerForReading} from './continuity-ledger-reading.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export const CONTINUITY_STORED_REVIEW_BYTES=16_777_216;
const hash=ContinuityCandidateSchema.shape.digest,id=ContinuityCandidateSchema.shape.scope.shape.tenantId;
const text=(max:number)=>z.string().min(1).max(max).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const waiver=z.strictObject({code:ContinuityIssueSchema.shape.code,path:text(2048),reason:text(1000)}),audit={version:z.literal(1),candidateDigest:hash,actorId:id,at:z.iso.datetime({precision:3}),digest:hash};
/** Mirrors the original immutable domain review, including legitimate historical reviewed outputs and rejections. */
const StoredReviewSchema=z.discriminatedUnion('status',[z.strictObject({...audit,status:z.literal('reviewed'),output:ContinuityCandidateSchema,waivers:z.array(waiver).max(2048)}),z.strictObject({...audit,status:z.literal('rejected'),reason:text(1000)})]);
export type StoredContinuityReview=z.infer<typeof StoredReviewSchema>;
type Reviewed=Extract<StoredContinuityReview,{status:'reviewed'}>;
export interface StoredContinuityReviewBinding{tenantId:string;projectKey:string;nativeProjectId:string;episodeId:string;snapshotRevision:number;candidateDigest:string;review:{status:'reviewed'|'rejected';actorId:string;at:string;digest:string};outputDigest?:string;draftDigest?:string;waiverCount?:number;issueCount?:number;waivers?:readonly {code:string;path:string;reason:string}[]}
export const continuityWaiverKey=(value:{code:string;path:string})=>JSON.stringify([value.code,value.path]);
async function digest(value:unknown):Promise<string>{try{return await screenplayPreparationHash(value);}catch{throw new ApiError('HASH_FAILED');}}
export async function captureStoredContinuityReview(input:unknown,binding:StoredContinuityReviewBinding):Promise<StoredContinuityReview>{
  let review:StoredContinuityReview;
  try{review=StoredReviewSchema.parse(snapshotJson(input,CONTINUITY_STORED_REVIEW_BYTES,65536));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
  const pin=binding.review;if(review.candidateDigest!==binding.candidateDigest||review.status!==pin.status||review.actorId!==pin.actorId||review.at!==pin.at||review.digest!==pin.digest)throw new ApiError('BAD_RESPONSE');
  if(review.status==='reviewed'){
    let output:Reviewed['output'];try{output=ContinuityCandidateSchema.parse(snapshotJson(review.output,CONTINUITY_CANDIDATE_BYTES,65536));}catch(problem){if(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT')throw new ApiError('INPUT_LIMIT');throw new ApiError('BAD_RESPONSE');}
    if(output.scope.tenantId!==binding.tenantId||output.scope.projectId!==binding.projectKey||binding.outputDigest!==undefined&&output.digest!==binding.outputDigest||binding.waiverCount!==undefined&&review.waivers.length!==binding.waiverCount||binding.issueCount!==undefined&&output.issues.length!==binding.issueCount||output.issues.some(row=>row.severity==='error'))throw new ApiError('BAD_RESPONSE');
    const draft=captureContinuityDraftForReading(output.draft,binding.episodeId),ledger=captureContinuityLedgerForReading(output.ledger,{nativeProjectId:binding.nativeProjectId,episodeId:binding.episodeId,snapshotRevision:binding.snapshotRevision});
    const warnings=new Set(output.issues.filter(row=>row.severity==='warning').map(continuityWaiverKey)),keys=new Set(review.waivers.map(continuityWaiverKey));
    if(keys.size!==review.waivers.length||keys.size!==warnings.size||[...keys].some(key=>!warnings.has(key))||binding.waivers!==undefined&&(binding.waivers.length!==review.waivers.length||binding.waivers.some((row,index)=>{const actual=review.status==='reviewed'?review.waivers[index]:undefined;return !actual||row.code!==actual.code||row.path!==actual.path||row.reason!==actual.reason;})))throw new ApiError('BAD_RESPONSE');
    const {digest:outputDigest,...outputBody}=output;if(await digest(outputBody)!==outputDigest||binding.draftDigest!==undefined&&await digest(draft)!==binding.draftDigest)throw new ApiError('BAD_RESPONSE');
    review={...review,output:{...output,draft,ledger}};
  }
  const {digest:reviewDigest,...body}=review;if(await digest(body)!==reviewDigest)throw new ApiError('BAD_RESPONSE');freezeScreenplayPreparation(review);return review;
}
