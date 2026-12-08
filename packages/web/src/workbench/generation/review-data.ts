import {z} from 'zod';
import {GenerationScopeSchema} from '@camery/ir/integration-generation';
import {GenerationCandidateReviewCommandSchema,GenerationCandidateReviewSchema,GENERATION_REVIEW_COMMAND_BYTES,GENERATION_REVIEW_RESULT_BYTES,type GenerationCandidateReview} from '@camery/ir/generation-candidate-review';
import {WorkbenchDraftKeySchema} from '@camery/ir/workbench-author-types';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {ApiError} from '../../api.js';

const Pending=z.strictObject({schema:z.literal('camery.image-review/local-v1'),scope:GenerationScopeSchema,key:WorkbenchDraftKeySchema,command:GenerationCandidateReviewCommandSchema});
export type GenerationReviewPending=z.infer<typeof Pending>;
export function captureGenerationReviewPending(input:unknown){try{const value=Pending.parse(snapshotJson(input,GENERATION_REVIEW_RESULT_BYTES,65536));if(new TextEncoder().encode(JSON.stringify(value.command)).byteLength>GENERATION_REVIEW_COMMAND_BYTES)throw new ApiError('INPUT_LIMIT');freezeScreenplayPreparation(value);return value;}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}}
export async function checkGenerationReview(input:unknown,pending?:GenerationReviewPending){try{const value=GenerationCandidateReviewSchema.parse(snapshotJson(input,GENERATION_REVIEW_RESULT_BYTES,65536)),{digest,...body}=value;if(digest!==await screenplayPreparationHash(body)||value.commandDigest!==await screenplayPreparationHash({scope:value.scope,command:value.command})||BigInt(value.revision)!==BigInt(value.command.expectedRevision??'0')+1n||pending&&(!jsonEqual(value.scope,pending.scope)||value.requestKey!==pending.key||!jsonEqual(value.command,pending.command)))throw new Error();freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('BAD_RESPONSE');}}
async function read(file:File){if(file.size>GENERATION_REVIEW_RESULT_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>GENERATION_REVIEW_RESULT_BYTES)throw new ApiError('INPUT_LIMIT');try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;}catch{throw new ApiError('INVALID_REQUEST');}}
export async function readGenerationReviewPending(file:File){return captureGenerationReviewPending(await read(file));}
export async function readGenerationReviewRecord(file:File){return checkGenerationReview(await read(file));}
function download(value:unknown,name:string){const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
export function exportGenerationReviewPending(value:GenerationReviewPending){download(captureGenerationReviewPending(value),'image-review-request-'+value.command.candidateId+'.json');}
export function exportGenerationReviewRecord(value:GenerationCandidateReview){download(value,'image-review-'+value.command.candidateId+'-r'+value.revision+'.json');}
