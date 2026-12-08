import {z} from 'zod';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {ShotCardContextQuerySchema,ShotCardContextSchema,shotCardContextMatches} from '@camery/ir/shot-card-context';
import {ShotCardPrepareCommandSchema} from '@camery/ir/shot-card-prepare';
import {shotCardSelectionFields} from '@camery/ir/shot-card-selection';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {SHOT_BLOCKING_SHOT_BYTES} from '@camery/ir/shot-blocking-context';
import {WorkbenchCandidateDetailSchema,type WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';

export const SHOT_CARD_PENDING_BYTES=1048576;
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Pending=z.strictObject({schema:z.literal('camery.shot-card-pending/local-v1'),scope:z.strictObject({tenantId:Id,userId:Id,projectId:Id}),actorId:ShotCardContextQuerySchema.shape.expectedProjectId,context:ShotCardContextSchema,command:ShotCardPrepareCommandSchema})
  .refine(value=>value.scope.projectId===value.context.projectKey&&value.command.contextDigest===value.context.digest&&shotCardContextMatches(value.command,value.context),{message:'Original shot card context and fixed native command'});
export type ShotCardPending=z.infer<typeof Pending>;
export function expectedShotCardAfter(value:ShotCardPending){return NativeShotSchema.parse({...value.context.shot,...shotCardSelectionFields(value.context.shot,value.command.selections),version:value.command.shot.version+1});}
export function captureShotCardPending(input:unknown):ShotCardPending{
  try{const value=Pending.parse(snapshotJson(input,SHOT_CARD_PENDING_BYTES,65536)),after=expectedShotCardAfter(value);if(new TextEncoder().encode(JSON.stringify(after)).byteLength>SHOT_BLOCKING_SHOT_BYTES)throw new ApiError('INPUT_LIMIT');freezeScreenplayPreparation(value);return value;}catch{throw new ApiError('INVALID_REQUEST');}
}
export async function readShotCardPending(bytes:Uint8Array):Promise<ShotCardPending>{
  if(bytes.byteLength>SHOT_CARD_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const value=captureShotCardPending(input),{digest,...body}=value.context;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');return value;
}
export function exportShotCardPending(input:ShotCardPending):void{const value=captureShotCardPending(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`shot-card-${value.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
export function captureShotCardCandidate(input:unknown,entry:ShotCardPending):WorkbenchCandidateDetail{
  try{const value=WorkbenchCandidateDetailSchema.parse(snapshotJson(input,983040,65536)),c=entry.command,op=value.operations?.[0];if(value.projectKey!==entry.scope.projectId||value.authorKey!==entry.scope.userId||value.authorId!==entry.actorId||!value.managed||value.applicationId!==c.applicationId||value.source.kind!=='manual'||value.scope.kind!=='project'||value.scope.id!==c.expectedProjectId||value.baseRevision!==c.expectedSnapshotRevision||value.baseWriteVersion!==c.expectedWriteVersion||value.operations?.length!==1||op?.kind!=='update'||op.collection!=='shots'||op.target!==c.shot.id)throw new ApiError('BAD_RESPONSE');
    if(!value.differences.length){if(value.status==='candidate'||value.status==='adopted')throw new ApiError('BAD_RESPONSE');return value;}if(value.differences.length!==1)throw new ApiError('BAD_RESPONSE');const d=value.differences[0]!;if(d.collection!=='shots'||d.id!==c.shot.id||d.kind!=='replace'||!jsonEqual(d.before,entry.context.shot)||!jsonEqual(d.after,expectedShotCardAfter(entry)))throw new ApiError('BAD_RESPONSE');return value;
  }catch{throw new ApiError('BAD_RESPONSE');}
}
