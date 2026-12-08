import {AccessError,authorize,parseIdentity,type Permission} from '@camery/access';
import {ModelError,type ModelModeRegistry} from '@camery/model-modes';
import {freeze} from '@camery/methods';
import {AnchorCastingCommandSchema,AnchorCastingCatalogSchema,AnchorCastingInstalledCatalogSchema,ANCHOR_CASTING_COMMAND_BYTES,ANCHOR_CASTING_CATALOG_BYTES} from '@camery/ir/anchor-casting';
import {VersionPersistenceError,type PostgresVersionStore} from '@camery/versioning/node';
import {resolveProjectAuthority} from '../projects/authority.js';
import {ProjectIdentityError,ProjectIdentityScopeSchema} from '../projects/contracts.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import type {PostgresProjectIdentityStore} from '../projects/identity-map.js';
import {AnchorCastingPreparationError} from './casting-contracts.js';
import {prepareAnchorCasting} from './casting-prepare.js';
import {CastingRecordKeySchema,createCastingRecord,captureCastingRecord,castingReceipt,type CastingRecordKey} from './casting-record.js';
import type {PostgresAnchorCastingStore} from './casting-store.js';
import {AnchorCastingLaunchCommandSchema,ANCHOR_CASTING_LAUNCH_BYTES} from '@camery/ir/anchor-casting-launch';
import {captureCastingLaunch,launchDigest} from './casting-launch-record.js';
import type {PostgresAnchorCastingLaunchStore} from './casting-launch-store.js';
import {AnchorCastingProgressSchema,ANCHOR_CASTING_PROGRESS_BYTES} from '@camery/ir/anchor-casting-progress';
import type {PostgresCastingProgressStore} from './casting-progress.js';
import {castingTaskId} from './casting-launch-record.js';
import {createHash} from 'node:crypto';
import {AnchorCastingImageQuerySchema,ANCHOR_CASTING_MEDIA_BYTES} from '@camery/ir/anchor-casting-media';
import {CastingArchiveSchema} from './casting-execution.js';
import type {PostgresCastingMediaReader} from './casting-media.js';

export interface AnchorCastingApplicationOptions{
  readonly tenantId:string;
  readonly preparationsEnabled?:boolean;
  readonly launchesEnabled?:boolean;
  readonly selectionAvailable?:(input:{tenantId:string;projectKey:string;nativeTenantId:string;nativeProjectId:string})=>boolean;
  readonly launches?:Pick<PostgresAnchorCastingLaunchStore,'find'|'start'>;
  readonly progress?:Pick<PostgresCastingProgressStore,'read'>;
  readonly media?:Pick<PostgresCastingMediaReader,'read'>;
  readonly identities:Pick<PostgresProjectIdentityStore,'resolve'>;
  readonly versions:Pick<PostgresVersionStore,'read'>;
  readonly preparations:Pick<PostgresAnchorCastingStore,'find'|'put'>;
  readonly profiles:{resolve(input:{tenantId:string;projectKey:string;subjectId:string;profileId:string}):unknown;list?(input:{tenantId:string;projectKey:string;subjectId:string}):unknown};
  readonly modes:Pick<ModelModeRegistry,'resolve'|'compile'>;
  readonly now?:()=>string;
}
type Context={subject:unknown;projectId:string};
/** Existing host authority is reused; only the original owner may read/replay private preparation input. */
export class AnchorCastingApplication{
  private readonly options:AnchorCastingApplicationOptions;
  constructor(options:AnchorCastingApplicationOptions){this.options=Object.freeze({...options});}
  private async run<T>(operation:string,action:()=>Promise<T>):Promise<T>{
    try{return await action();}catch(error){
      if(error instanceof AccessError||error instanceof ProjectIdentityError||error instanceof ProjectApplicationError||error instanceof VersionPersistenceError)throw error;
      if(error instanceof AnchorCastingPreparationError){
        const code=error.code==='INPUT_LIMIT'?'INPUT_LIMIT':error.code==='NOT_FOUND'?'NOT_FOUND':error.code==='STALE_SOURCE'||error.code==='CONFLICT'?'CONFLICT':error.code==='PROFILE_MISMATCH'||error.code==='UNSUPPORTED_MODE'?'SOURCE_POLICY_MISSING':'INVALID_INPUT';
        throw new ProjectApplicationError(code,'anchor casting '+error.context);
      }
      if(error instanceof ModelError)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting installed mode '+error.code);
      throw new ProjectApplicationError('STORAGE_FAILED',operation);
    }
  }
  private async authority(input:Context,permission:Permission){
    const subject=parseIdentity(input.subject),projectId=captureProjectCommand(ProjectIdentityScopeSchema.shape.projectId,input.projectId,'anchor casting project',1024);
    authorize(subject,this.options.tenantId,projectId,permission);
    const actual=await resolveProjectAuthority({identities:this.options.identities,subject,projectId,permission});
    return freeze({tenantId:this.options.tenantId,projectKey:projectId,subjectId:subject.userId,authorId:actual.principal.id,target:actual.versionKey});
  }
  async prepare(input:Context&{command:unknown}){
    return this.run('anchor casting preparation',async()=>{
      const command=captureProjectCommand(AnchorCastingCommandSchema,input.command,'anchor casting preparation command',ANCHOR_CASTING_COMMAND_BYTES);
      const authority=await this.authority(input,'candidate:write'),key:CastingRecordKey={...authority,preparationId:command.preparationId};
      const commandDigest=projectCommandDigest(command,ANCHOR_CASTING_COMMAND_BYTES,'anchor casting original command');
      const original=(value:unknown)=>{const record=captureCastingRecord(value,key);if(record.preparation.commandDigest!==commandDigest)throw new ProjectApplicationError('CONFLICT','anchor casting preparation ID reused with changed command');return castingReceipt(record);};
      const previous=await this.options.preparations.find(key);
      if(previous)return original(previous);
      if(this.options.preparationsEnabled===false)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting new preparations disabled');
      // Source/configuration are consulted only for a new original identity, never during a saved replay.
      try{
        const stored=await this.options.versions.read(authority.target);
        if(!stored)throw new ProjectApplicationError('NOT_FOUND','anchor casting native project');
        const profile=await this.options.profiles.resolve({tenantId:authority.tenantId,projectKey:authority.projectKey,subjectId:authority.subjectId,profileId:command.profileId});
        const prepared=prepareAnchorCasting({...authority,stored,command,profile,modes:this.options.modes});
        const record=createCastingRecord({...prepared,createdAt:this.options.now?.()??new Date().toISOString()});
        return original(await this.options.preparations.put(record));
      }catch(error){
        // Another copy of this original request may have saved while a newer source/profile made this attempt fail.
        const concurrent=await this.options.preparations.find(key);if(concurrent)return original(concurrent);throw error;
      }
    });
  }
  async read(input:Context&{preparationId:string}){
    return this.run('anchor casting preparation read',async()=>{
      const preparationId=captureProjectCommand(CastingRecordKeySchema.shape.preparationId,input.preparationId,'anchor casting original identity',1024);
      const authority=await this.authority(input,'project:read'),key={...authority,preparationId},record=await this.options.preparations.find(key);
      if(!record)throw new ProjectApplicationError('NOT_FOUND','anchor casting saved preparation');return castingReceipt(captureCastingRecord(record,key));
    });
  }
  async catalog(input:Context){
    return this.run('anchor casting installed catalog',async()=>{
      const authority=await this.authority(input,'project:read');
      if(typeof this.options.profiles.list!=='function')throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting installed catalog unavailable');
      const installed=captureProjectCommand(AnchorCastingInstalledCatalogSchema,await this.options.profiles.list({tenantId:authority.tenantId,projectKey:authority.projectKey,subjectId:authority.subjectId}),'anchor casting installed catalog projection',ANCHOR_CASTING_CATALOG_BYTES-8192);
      const body={contractVersion:1 as const,tenantId:authority.tenantId,projectKey:authority.projectKey,subjectId:authority.subjectId,authorId:authority.authorId,nativeTenantId:authority.target.tenantId,nativeProjectId:authority.target.projectId,preparationsEnabled:this.options.preparationsEnabled!==false,launchesEnabled:this.options.launchesEnabled===true&&!!this.options.launches,selectionsEnabled:this.options.selectionAvailable?.({tenantId:authority.tenantId,projectKey:authority.projectKey,nativeTenantId:authority.target.tenantId,nativeProjectId:authority.target.projectId})===true,source:'installed_configuration' as const,generationState:'not_requested' as const,...installed};
      return captureProjectCommand(AnchorCastingCatalogSchema,{...body,digest:projectCommandDigest(body,ANCHOR_CASTING_CATALOG_BYTES)},'anchor casting complete catalog',ANCHOR_CASTING_CATALOG_BYTES);
    });
  }
  async launch(input:Context&{command:unknown}){
    return this.run('anchor casting launch',async()=>{
      const command=captureProjectCommand(AnchorCastingLaunchCommandSchema,input.command,'anchor casting explicit launch command',ANCHOR_CASTING_LAUNCH_BYTES),authority=await this.authority(input,'task:run'),key={...authority,preparationId:command.preparationId},store=this.options.launches;
      if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting launch storage unavailable');
      const original=(value:unknown)=>{const record=captureCastingLaunch(value,key);if(record.receipt.commandDigest!==launchDigest(command))throw new ProjectApplicationError('CONFLICT','anchor casting original launch changed');return record.receipt;};
      const prior=await store.find(key);if(prior)return original(prior);
      if(this.options.launchesEnabled!==true)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting new launches disabled');
      try{return original(await store.start({key,command,createdAt:this.options.now?.()??new Date().toISOString()}));}
      catch(error){const concurrent=await store.find(key);if(concurrent)return original(concurrent);throw error;}
    });
  }
  async readImage(input:Context&{preparationId:string;candidateId:string;query:unknown}){
    return this.run('anchor casting original image read',async()=>{
      const candidateId=captureProjectCommand(CastingArchiveSchema.shape.candidateId,input.candidateId,'casting image candidate ID',1024),query=captureProjectCommand(AnchorCastingImageQuerySchema,input.query,'casting image original archive query',1024),store=this.options.media;
      if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','casting image reader unavailable');
      // The existing owner-scoped journal reader proves a completed original archive before any bytes are exposed.
      const progress=await this.readProgress({subject:input.subject,projectId:input.projectId,preparationId:input.preparationId}),candidate=progress.candidates.find(value=>value.id===candidateId),expected=candidate?.archive;
      if(!expected)throw new ProjectApplicationError('NOT_FOUND','casting completed candidate archive');
      if(expected.digest!==query.archiveDigest)throw new ProjectApplicationError('CONFLICT','casting requested archive changed');
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
      try{
        const actual=await store.read({reference:progress.reference,taskId:progress.task.id,candidateId},controller.signal);
        if(!(actual.bytes instanceof Uint8Array)||actual.bytes.byteLength!==expected.bytes||actual.bytes.byteLength===0||actual.bytes.byteLength>ANCHOR_CASTING_MEDIA_BYTES)throw new ProjectApplicationError('STORAGE_FAILED','casting actual image byte limit');
        const bytes=Buffer.from(actual.bytes),receipt=captureProjectCommand(CastingArchiveSchema,actual.receipt,'casting actual image receipt',32_768),{digest,...body}=receipt;
        if(digest!==expected.digest||digest!==projectCommandDigest(body,1_048_576)||receipt.taskId!==progress.task.id||receipt.candidateId!==candidateId||projectCommandDigest(receipt.reference,8192)!==projectCommandDigest(progress.reference,8192)||receipt.media.sha256!==expected.sha256||receipt.media.bytes!==expected.bytes||projectCommandDigest(receipt.media.image,1024)!==projectCommandDigest(expected.image,1024)||receipt.specification!==expected.specification||receipt.archivedAt!==expected.archivedAt||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)throw new ProjectApplicationError('STORAGE_FAILED','casting image actual original bytes and receipt');
        controller.signal.throwIfAborted();return {bytes,mime:receipt.media.image.mime,candidateId,archiveDigest:receipt.digest};
      }finally{clearTimeout(timer);}
    });
  }
  async readProgress(input:Context&{preparationId:string}){
    return this.run('anchor casting task progress read',async()=>{
      const preparationId=captureProjectCommand(AnchorCastingLaunchCommandSchema.shape.preparationId,input.preparationId,'anchor casting progress preparation ID',1024),authority=await this.authority(input,'project:read'),key={...authority,preparationId},store=this.options.progress;
      if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting progress reader unavailable');
      const value=captureProjectCommand(AnchorCastingProgressSchema,await store.read(key),'casting actual complete progress',ANCHOR_CASTING_PROGRESS_BYTES),ref=value.reference,{digest,...body}=value;
      if(ref.tenantId!==key.tenantId||ref.projectKey!==key.projectKey||ref.subjectId!==key.subjectId||ref.authorId!==key.authorId||ref.nativeTenantId!==key.target.tenantId||ref.nativeProjectId!==key.target.projectId||ref.preparationId!==preparationId||value.task.id!==castingTaskId(ref)||digest!==projectCommandDigest(body,ANCHOR_CASTING_PROGRESS_BYTES))throw new ProjectApplicationError('STORAGE_FAILED','casting progress owner and digest');return value;
    });
  }
  async readLaunch(input:Context&{preparationId:string}){
    return this.run('anchor casting original launch read',async()=>{
      const preparationId=captureProjectCommand(AnchorCastingLaunchCommandSchema.shape.preparationId,input.preparationId,'anchor casting launch preparation ID',1024),authority=await this.authority(input,'project:read'),key={...authority,preparationId},store=this.options.launches;
      if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','anchor casting launch storage unavailable');const value=await store.find(key);if(!value)throw new ProjectApplicationError('NOT_FOUND','anchor casting original launch');return captureCastingLaunch(value,key).receipt;
    });
  }
}
