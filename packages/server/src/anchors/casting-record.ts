import {z} from 'zod';
import {ComfyWorkflowTemplate,type JsonObject} from '@camery/model-modes';
import {freeze} from '@camery/methods';
import {AnchorCastingCommandSchema,AnchorCastingPreparationSchema,AnchorCastingReceiptSchema,ANCHOR_CASTING_COMMAND_BYTES,ANCHOR_CASTING_PLAN_BYTES,ANCHOR_CASTING_RECEIPT_BYTES} from '@camery/ir/anchor-casting';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {AnchorCastingProfileSchema,ANCHOR_CASTING_PROFILE_BYTES,ANCHOR_CASTING_EXECUTION_BYTES,ANCHOR_CASTING_RECORD_BYTES} from './casting-contracts.js';
import {castingCandidateRequestDigest} from './casting-identity.js';

const fields=AnchorCastingPreparationSchema.shape,Hash=fields.digest;
export const CastingRecordKeySchema=z.strictObject({tenantId:fields.tenantId,projectKey:fields.projectKey,preparationId:fields.preparationId,subjectId:fields.subjectId,authorId:fields.authorId,target:z.strictObject({tenantId:fields.source.shape.nativeTenantId,projectId:fields.source.shape.projectId})});
export type CastingRecordKey=z.infer<typeof CastingRecordKeySchema>;
export const CastingExecutionSchema=z.strictObject({command:AnchorCastingCommandSchema,profile:AnchorCastingProfileSchema,profileDigest:Hash,candidates:z.array(fields.candidates.element.extend({parameters:z.record(z.string(),z.json()),compiledWorkflowDigest:Hash})).min(1).max(8)});
const Body=z.strictObject({contractVersion:z.literal(1),preparation:AnchorCastingPreparationSchema,execution:CastingExecutionSchema,createdAt:z.iso.datetime({precision:3})});
export const CastingRecordSchema=Body.extend({recordDigest:Hash});
export type CastingRecord=z.infer<typeof CastingRecordSchema>;
export const castingRecordDigest=(value:unknown,bytes=ANCHOR_CASTING_RECORD_BYTES)=>projectCommandDigest(value,bytes,'anchor casting journal digest');
const equal=(a:unknown,b:unknown)=>castingRecordDigest(a)===castingRecordDigest(b);
export function castingRecordKey(preparation:z.infer<typeof AnchorCastingPreparationSchema>):CastingRecordKey{
  return {tenantId:preparation.tenantId,projectKey:preparation.projectKey,preparationId:preparation.preparationId,subjectId:preparation.subjectId,authorId:preparation.authorId,target:{tenantId:preparation.source.nativeTenantId,projectId:preparation.source.projectId}};
}
function broken(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','anchor casting stored '+detail);}
/** Decode only saved content. Never resolve a newer profile/mode, generate a new seed or read a newer native head. */
export function captureCastingRecord(input:unknown,key?:CastingRecordKey):Readonly<CastingRecord>{
  try{
    const record=captureProjectCommand(CastingRecordSchema,input,'stored anchor casting record',ANCHOR_CASTING_RECORD_BYTES);
    const {recordDigest,...body}=record,{preparation:p,execution:e}=record,{digest,...publicBody}=p,command=e.command,profile=e.profile;
    if(castingRecordDigest(body)!==recordDigest||castingRecordDigest(publicBody,ANCHOR_CASTING_PLAN_BYTES)!==digest||castingRecordDigest(command,ANCHOR_CASTING_COMMAND_BYTES)!==p.commandDigest||castingRecordDigest(profile,ANCHOR_CASTING_PROFILE_BYTES)!==e.profileDigest)broken('digests');
    captureProjectCommand(CastingExecutionSchema,e,'complete private anchor casting input',ANCHOR_CASTING_EXECUTION_BYTES);
    if(key&&!equal(castingRecordKey(p),key))broken('owner and native binding');
    if(command.preparationId!==p.preparationId||command.expectedProjectId!==p.source.projectId||command.expectedSnapshotRevision!==p.source.snapshotRevision||command.expectedWriteVersion!==p.source.writeVersion||!equal(command.target,p.source.target)||!equal(command.retainedSources??[],p.source.retainedSources)||!equal(command.budgetCap,p.budgetCap)||!equal(command.resolution,p.resolution)||command.aspectRatio!==p.aspectRatio)broken('original command and source');
    if((command.appearance===undefined)!==(p.source.appearance===undefined))broken('appearance presence');
    if(command.appearance&&p.source.appearance){const a=p.source.appearance;if(command.target.kind!=='view'||!command.useRootImage||!p.source.rootLock||a.id!==command.appearance.id||a.version!==command.appearance.version||![a,a.character].every(pin=>p.source.readSet.some(ref=>ref.id===pin.id&&ref.version===pin.version)))broken('original adopted appearance and character pins');}
    if(profile.id!==command.profileId||p.profile.id!==profile.id||p.profile.connectionId!==profile.connectionId||!equal(command.mode,profile.mode)||!equal(profile.mode,p.profile.mode)||castingRecordDigest(profile.workflow,ANCHOR_CASTING_PROFILE_BYTES)!==p.profile.workflowDigest)broken('installed configuration');
    if(command.expectedProfileDigest!==undefined&&command.expectedProfileDigest!==e.profileDigest)broken('original selected configuration digest');
    if(e.candidates.length!==command.candidateIds.length||p.candidates.length!==e.candidates.length)broken('complete candidate count');
    const names=[...Object.keys(profile.staticParameters),...Object.values(profile.parameters),...Object.values(profile.referenceParameters)],mapped=new Set(profile.mappings.map(row=>row.parameter));
    if(new Set(names).size!==names.length||names.length!==mapped.size||names.some(name=>!mapped.has(name)))broken('workflow parameter coverage');
    if(Object.keys(profile.referenceParameters).length!==p.references.length||new Set(p.references.map(ref=>ref.slot)).size!==p.references.length||p.references.some((ref,index)=>ref.rank!==index||!Object.hasOwn(profile.referenceParameters,ref.slot)||ref.asset.mediaType!=='image'))broken('reference slots');
    const template=new ComfyWorkflowTemplate({workflow:profile.workflow as JsonObject,mappings:profile.mappings});
    for(const [index,candidate] of e.candidates.entries()){
      const {parameters,compiledWorkflowDigest,...publicCandidate}=candidate;
      if(candidate.index!==index||candidate.id!==command.candidateIds[index]||candidate.seed!==command.seeds[index]||candidate.callKey!==`${command.preparationId}-candidate-${index}`||!equal(publicCandidate,p.candidates[index]))broken('candidate identity');
      const expected:JsonObject={...profile.staticParameters,[profile.parameters.prompt]:p.prompt.text,[profile.parameters.seed]:candidate.seed,[profile.parameters.width]:command.resolution.width,[profile.parameters.height]:command.resolution.height};
      for(const ref of p.references)expected[profile.referenceParameters[ref.slot]!]=ref.plannedInputName;
      if(!equal(expected,parameters)||castingRecordDigest(template.compile(parameters as JsonObject),ANCHOR_CASTING_PROFILE_BYTES)!==compiledWorkflowDigest)broken('compiled workflow');
      const {requestDigest,...identity}=publicCandidate;
      if(castingCandidateRequestDigest({scope:{tenantId:p.tenantId,projectKey:p.projectKey,subjectId:p.subjectId,authorId:p.authorId},source:p.source,commandDigest:p.commandDigest,candidate:identity,mode:p.profile.mode,connectionId:p.profile.connectionId,compiledWorkflowDigest,references:p.references})!==requestDigest)broken('candidate request digest');
    }
    return record;
  }catch{throw new ProjectApplicationError('STORAGE_FAILED','anchor casting immutable record integrity');}
}
export function createCastingRecord(input:{preparation:unknown;execution:unknown;createdAt:string}):Readonly<CastingRecord>{
  const body=captureProjectCommand(Body,{contractVersion:1,...input},'new anchor casting record',ANCHOR_CASTING_RECORD_BYTES);
  return captureCastingRecord({...body,recordDigest:castingRecordDigest(body)});
}
export function castingReceipt(record:CastingRecord){
  return freeze(captureProjectCommand(AnchorCastingReceiptSchema,{contractVersion:1,storageState:'saved',createdAt:record.createdAt,recordDigest:record.recordDigest,preparation:record.preparation},'anchor casting public receipt',ANCHOR_CASTING_RECEIPT_BYTES));
}
