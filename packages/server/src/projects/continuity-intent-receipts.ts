import type {PoolClient} from 'pg';
import type {PersistedChangeResult,VersionTransactionContext} from '@camery/versioning/node';
import {readContinuityNativeBinding} from '@camery/script/continuity/node';
import type {ContinuityReviewHost} from '@camery/script/continuity/node';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ContinuityExecutionSchema,ContinuityProjectReceiptSchema,CONTINUITY_RECEIPT_BYTES} from './continuity-intent-contracts.js';
import type {ContinuityExecution,ContinuityProjectIntent,ContinuityProjectDecision,ContinuityProjectReceipt} from './continuity-intent-contracts.js';
const same=(a:unknown,b:unknown)=>projectCommandDigest(a,CONTINUITY_RECEIPT_BYTES)===projectCommandDigest(b,CONTINUITY_RECEIPT_BYTES);
function refuse(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','continuity journal '+detail);}
export const captureContinuityExecution=(input:unknown)=>captureProjectCommand(ContinuityExecutionSchema,input,'continuity native execution',CONTINUITY_RECEIPT_BYTES);
export function continuityActualReceipt(changeId:string,target:{projectId:string},request:ContinuityExecution['mapping']['request'],result:Readonly<PersistedChangeResult>):ContinuityProjectReceipt{
  const change=result.state.changes.find(row=>row.request.id===changeId),adoption=result.state.adoptions.find(row=>row.change_set_id===changeId)??null;
  if(!change||!same(change.request,request)||result.state.head.project.id!==target.projectId||result.status==='adopted'&&(change.status!=='adopted'||!adoption))refuse('actual native receipt');
  return captureProjectCommand(ContinuityProjectReceiptSchema,{version:1,changeId,status:result.status,snapshotRevision:result.state.head.revision.number,writeVersion:result.writeVersion,issues:result.issues,warnings:result.warnings,adoption,rejection:change.rejection??null},'continuity original action receipt',CONTINUITY_RECEIPT_BYTES);
}
function target(intent:ContinuityProjectIntent|ContinuityProjectDecision,execution:ContinuityExecution,context:VersionTransactionContext){
  if(!same(context.project,intent.target)||!same(context.expectation,intent.expectation)||!same(execution.expectation,intent.expectation)||!same(execution.mapping.binding.target,intent.target)||execution.mapping.binding.changeId!==intent.changeId)refuse('execution target and expectation');
}
export function continuityPreparationExecution(intent:ContinuityProjectIntent,execution:ContinuityExecution,result:Readonly<PersistedChangeResult>,context:VersionTransactionContext):void{
  target(intent,execution,context);const request=execution.mapping.request;
  if(context.operation!=='submit'||result.status!=='candidate'||result.state.head.revision.number!==intent.expectation.expectedSnapshotRevision||request.base_revision!==intent.expectation.expectedSnapshotRevision||request.author.kind!=='user'||request.author.id!==intent.actor.id)refuse('original preparation action');
  try{if(typeof context.requestSignature!=='string'||Buffer.byteLength(context.requestSignature)>8388608||!same(JSON.parse(context.requestSignature),request))refuse('original preparation request');}catch{refuse('original preparation request');}
}
export function continuityDecisionExecution(intent:ContinuityProjectDecision,execution:ContinuityExecution,receipt:ContinuityProjectReceipt,context:VersionTransactionContext):void{
  target(intent,execution,context);if(context.operation==='submit'||context.operation!==intent.action||context.changeId!==intent.changeId||context.actor.kind!=='user'||context.actor.id!==intent.actor.id||!same(context.scope,intent.adoptionScope)||context.at!==intent.at)refuse('original decision authority');
  if(context.operation==='reject'&&context.reason!==intent.reason)refuse('original rejection reason');if(receipt.issues.length)return;
  if(context.operation==='adopt'){if(receipt.status!=='adopted'||!receipt.adoption||!context.replayed&&(receipt.adoption.actor_id!==intent.actor.id||receipt.adoption.at!==intent.at||!same(receipt.adoption.scope,intent.adoptionScope)))refuse('original adoption audit');}
  else if(receipt.status!=='rejected'||!receipt.rejection||receipt.rejection.actor_id!==intent.actor.id||receipt.rejection.reason!==intent.reason||receipt.rejection.at!==intent.at)refuse('original rejection audit');
}
/** The journal acknowledgement is written after the domain callback on the same native client. It cannot fabricate a binding. */
export async function continuityExecutionProof(client:PoolClient,intent:ContinuityProjectIntent|ContinuityProjectDecision,execution:ContinuityExecution,host:ContinuityReviewHost):Promise<void>{
  const b=execution.mapping.binding,key='source' in intent?{...intent.scope,candidateId:intent.source.command.candidateId}:intent.sourceKey,episodeId='source' in intent?intent.source.command.episodeId:intent.adoptionScope.id;
  if(host.actor.kind!=='human'||host.actor.id!==intent.actor.key||!same(host.scope,intent.scope)||'at'in intent&&host.at!==intent.at||!same(b.key,key)||!same(b.target,intent.target)||b.changeId!==intent.changeId||b.episodeId!==episodeId||!same(execution.expectation,intent.expectation))refuse('domain human and source pins');
  if('source'in intent&&(b.candidateDigest!==intent.source.candidateDigest||b.reviewDigest!==intent.source.reviewDigest||b.sourceRevision!==intent.expectation.expectedSnapshotRevision||b.packageDigest!==intent.source.command.expectedPackageDigest||b.author.id!==intent.actor.id||b.snapshot.id!==intent.snapshotId||b.operationId!==intent.operationId))refuse('frozen source and identities');
  const saved=await readContinuityNativeBinding(client,intent.target,intent.changeId);if(!saved||!same(saved,b))refuse('actual domain binding');
}
