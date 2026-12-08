import type {Pool} from 'pg';
import {ContinuityStoryboardPackage} from '@camery/ir';
import {prepareContinuityNativeMapping,readContinuityNativeBinding,readContinuityNativeReceipt,readContinuityNativeAdoption,authorizeContinuityHost} from '@camery/script/continuity/node';
import type {ContinuityReviewHost,ContinuityProgress} from '@camery/script/continuity/node';
import type {VersionProjectKey} from '@camery/versioning/node';
import {ScreenplayLedgerApplication} from '../editorial/screenplay-ledger-application.js';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {projectCommandTransaction} from './project-command-transaction.js';
import type {ContinuityProjectIntent,ContinuityExecution} from './continuity-intent-contracts.js';
import type {ScreenplayLedgerPrepareCommand} from '@camery/ir/screenplay-ledger';
import type {EditorialOptions} from '../editorial/options.js';
import type {ProjectApplicationOptions} from './options.js';

interface Context{subject:unknown;projectId:string}
interface Material{readonly head:ReturnType<typeof ContinuityStoryboardPackage.parse>;readonly progress:ContinuityProgress}
export interface ContinuityAdoptionSource{
  readReviewed(input:Context&{command:ScreenplayLedgerPrepareCommand;target:VersionProjectKey}):Promise<Material>;
  materialize(input:Context&{intent:ContinuityProjectIntent}):Promise<Material&{execution:ContinuityExecution}>;
  binding(input:{target:VersionProjectKey;changeId:string;scope:{tenantId:string;projectId:string}},host:ContinuityReviewHost):Promise<Awaited<ReturnType<typeof readContinuityNativeBinding>>>;
  bindingForSource(input:{target:VersionProjectKey;candidateId:string;scope:{tenantId:string;projectId:string}},host:ContinuityReviewHost):Promise<Awaited<ReturnType<typeof readContinuityNativeBinding>>>;
  adopted(input:{target:VersionProjectKey;changeId:string;scope:{tenantId:string;projectId:string}},host:ContinuityReviewHost):Promise<{previous:Awaited<ReturnType<typeof readContinuityNativeAdoption>>;receipt:NonNullable<Awaited<ReturnType<typeof readContinuityNativeReceipt>>>}>;
}
const same=(a:unknown,b:unknown)=>projectCommandDigest(a,67108864)===projectCommandDigest(b,67108864);
/** Reuse the exact script-to-ledger preparation replay; this reader grants neither a native write nor adoption. */
export class PostgresContinuityAdoptionSource extends ScreenplayLedgerApplication implements ContinuityAdoptionSource{
  constructor(private readonly nativePool:Pool,tenantId:string,options:EditorialOptions,identities:ProjectApplicationOptions['identities']){super(tenantId,options,identities);}
  async readReviewed(input:Context&{command:ScreenplayLedgerPrepareCommand;target:VersionProjectKey}):Promise<Material>{
    const loaded=await this.stored(input,input.command),p=loaded.progress.preparation;
    if(!same(p.source.target,input.target))throw new ProjectApplicationError('STORAGE_FAILED','continuity source target');
    const review=loaded.progress.review;if(!review||review.status!=='reviewed')throw new ProjectApplicationError('CONFLICT','continuity source requires original human review');
    if(!same(review.output.draft,p.candidate.draft))throw new ProjectApplicationError('CONFLICT','continuity review differs from adopted screenplay');
    const head=await projectCommandTransaction(this.nativePool,'continuity original snapshot',async client=>{const rows=await client.query('SELECT package FROM camery_versioning.snapshots WHERE tenant_id=$1 AND project_id=$2 AND revision=$3',[input.target.tenantId,input.target.projectId,p.source.snapshotRevision]);if(rows.rows.length!==1)throw new ProjectApplicationError('STORAGE_FAILED','continuity original snapshot cardinality');return captureProjectCommand(ContinuityStoryboardPackage,rows.rows[0].package,'continuity original snapshot',67108864);});
    if(head.project.id!==input.target.projectId||head.revision.status!=='adopted'||head.revision.number!==p.source.snapshotRevision||head.package_id!==p.source.packageId||projectCommandDigest(head,67108864)!==p.source.packageDigest)throw new ProjectApplicationError('STORAGE_FAILED','continuity original snapshot binding');
    return {head,progress:loaded.progress};
  }
  async materialize(input:Context&{intent:ContinuityProjectIntent}){
    const intent=input.intent,material=await this.readReviewed({...input,command:intent.source.command,target:intent.target}),p=material.progress.preparation,review=material.progress.review!;
    if(p.digest!==intent.source.preparationDigest||p.candidate.digest!==intent.source.candidateDigest||review.digest!==intent.source.reviewDigest||p.source.contextDigest!==intent.source.contextDigest)throw new ProjectApplicationError('CONFLICT','continuity immutable journal source');
    // Historical recompilation recovers original IDs without granting currentness for a new adoption.
    const mapping=prepareContinuityNativeMapping({head:material.head,progress:{...material.progress,current:true},changeId:intent.changeId,snapshotId:intent.snapshotId,operationId:intent.operationId,author:{kind:'user',id:intent.actor.id}});
    return {...material,execution:{mapping,expectation:intent.expectation}};
  }
  async binding(input:{target:VersionProjectKey;changeId:string;scope:{tenantId:string;projectId:string}},host:ContinuityReviewHost){
    authorizeContinuityHost(host,'continuity:read',input.scope);
    return projectCommandTransaction(this.nativePool,'continuity original binding',async client=>{const binding=await readContinuityNativeBinding(client,input.target,input.changeId);if(binding&&!same({tenantId:binding.key.tenantId,projectId:binding.key.projectId},input.scope))throw new ProjectApplicationError('STORAGE_FAILED','continuity binding scope');return binding;});
  }
  async adopted(input:{target:VersionProjectKey;changeId:string;scope:{tenantId:string;projectId:string}},host:ContinuityReviewHost){
    authorizeContinuityHost(host,'continuity:read',input.scope);
    return projectCommandTransaction(this.nativePool,'continuity actual adoption',async client=>{const receipt=await readContinuityNativeReceipt(client,input.target,input.changeId);if(!receipt||!same({tenantId:receipt.key.tenantId,projectId:receipt.key.projectId},input.scope))throw new ProjectApplicationError('NOT_FOUND','continuity original adoption proof');return {previous:await readContinuityNativeAdoption(client,input),receipt};});
  }
  async bindingForSource(input:{target:VersionProjectKey;candidateId:string;scope:{tenantId:string;projectId:string}},host:ContinuityReviewHost){
    authorizeContinuityHost(host,'continuity:read',input.scope);
    return projectCommandTransaction(this.nativePool,'continuity original source binding',async client=>{const rows=await client.query<{change_id:string}>('SELECT change_id FROM camery_continuity.native_bindings WHERE tenant_id=$1 AND project_id=$2 AND candidate_id=$3 AND formal_tenant_id=$4 AND formal_project_id=$5',[input.scope.tenantId,input.scope.projectId,input.candidateId,input.target.tenantId,input.target.projectId]);if(rows.rows.length>1)throw new ProjectApplicationError('STORAGE_FAILED','continuity source binding cardinality');if(!rows.rows[0])return null;const result=await readContinuityNativeBinding(client,input.target,rows.rows[0].change_id);if(!result||!same(result.key,{...input.scope,candidateId:input.candidateId}))throw new ProjectApplicationError('STORAGE_FAILED','continuity source binding owner');return result;});
  }
}
