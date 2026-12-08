import {AccessError,authorize,parseIdentity,type Permission} from '@camery/access';
import {ModelError,type ModelModeRegistry} from '@camery/model-modes';
import {freeze} from '@camery/methods';
import {VoiceCastingCommandSchema,VOICE_CASTING_COMMAND_BYTES} from '@camery/ir/voice-casting';
import {VoiceCastingCatalogSchema,VoiceCastingInstalledCatalogSchema,VOICE_CASTING_CATALOG_BYTES} from '@camery/ir/voice-casting-catalog';
import {VoiceCastingLaunchCommandSchema,VOICE_CASTING_LAUNCH_BYTES} from '@camery/ir/voice-casting-launch';
import {VoiceCastingProgressSchema,VOICE_CASTING_PROGRESS_BYTES} from '@camery/ir/voice-casting-progress';
import {VoiceCastingAudioQuerySchema,VOICE_CASTING_MEDIA_BYTES} from '@camery/ir/voice-casting-media';
import {VersionPersistenceError,type PostgresVersionStore} from '@camery/versioning/node';
import {resolveProjectAuthority} from '../projects/authority.js';
import {ProjectIdentityError,ProjectIdentityScopeSchema} from '../projects/contracts.js';
import type {PostgresProjectIdentityStore} from '../projects/identity-map.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {VoiceCastingPreparationError} from './voice-casting-contracts.js';
import {prepareVoiceCasting} from './voice-casting-prepare.js';
import {VoiceCastingRecordKeySchema,createVoiceCastingRecord,captureVoiceCastingRecord,voiceCastingReceipt,type VoiceCastingRecordKey} from './voice-casting-record.js';
import type {PostgresVoiceCastingStore} from './voice-casting-store.js';
import type {PostgresVoiceCastingLaunchStore} from './voice-casting-launch-store.js';
import {captureVoiceCastingLaunch,voiceLaunchDigest} from './voice-casting-launch-record.js';
import {voiceCastingTaskId} from './voice-casting-launch-record.js';
import type {PostgresVoiceCastingProgressStore} from './voice-casting-progress.js';
import type {PostgresVoiceCastingMediaReader} from './voice-casting-media.js';
import {VoiceCastingArchiveSchema} from './voice-casting-execution.js';
import {probeVoiceCastingWav} from './voice-casting-audio.js';

export interface VoiceCastingApplicationOptions{
  readonly tenantId:string;readonly preparationsEnabled?:boolean;readonly launchesEnabled?:boolean;
  readonly identities:Pick<PostgresProjectIdentityStore,'resolve'>;readonly versions:Pick<PostgresVersionStore,'read'>;
  readonly preparations:Pick<PostgresVoiceCastingStore,'find'|'put'>;readonly launches?:Pick<PostgresVoiceCastingLaunchStore,'find'|'start'>;
  readonly progress?:Pick<PostgresVoiceCastingProgressStore,'read'>;readonly media?:Pick<PostgresVoiceCastingMediaReader,'read'>;
  readonly profiles:{resolve(input:{tenantId:string;projectKey:string;subjectId:string;profileId:string}):unknown;list?(input:{tenantId:string;projectKey:string;subjectId:string}):unknown};
  readonly modes:Pick<ModelModeRegistry,'resolve'|'compile'>;readonly now?:()=>string;
  readonly operations?:{run<Result>(execute:()=>Promise<Result>):Promise<Result>};
  readonly selectionAvailable?:(scope:{tenantId:string;projectKey:string;nativeTenantId:string;nativeProjectId:string})=>boolean;
}
type Context={subject:unknown;projectId:string};
/** Existing authority, original owner and native mapping. New prepares/launches default to disabled; historical reads remain available. */
export class VoiceCastingApplication{
  private readonly options:VoiceCastingApplicationOptions;
  constructor(options:VoiceCastingApplicationOptions){this.options=Object.freeze({...options,tenantId:captureProjectCommand(VoiceCastingRecordKeySchema.shape.tenantId,options.tenantId,'voice application installed tenant',1024)});}
  private run<Result>(operation:string,action:()=>Promise<Result>):Promise<Result>{
    const execute=async()=>{try{return await action();}catch(problem){
      if(problem instanceof AccessError||problem instanceof ProjectIdentityError||problem instanceof ProjectApplicationError||problem instanceof VersionPersistenceError)throw problem;
      if(problem instanceof VoiceCastingPreparationError){const code=problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='STALE_SOURCE'||problem.code==='CONFLICT'?'CONFLICT':problem.code==='PROFILE_MISMATCH'||problem.code==='UNSUPPORTED_MODE'?'SOURCE_POLICY_MISSING':'INVALID_INPUT';throw new ProjectApplicationError(code,'voice preparation '+problem.context);}
      if(problem instanceof ModelError)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice installed mode '+problem.code);throw new ProjectApplicationError('STORAGE_FAILED',operation);
    }};
    return this.options.operations?this.options.operations.run(execute):execute();
  }
  private async authority(input:Context,permission:Permission){
    const subject=parseIdentity(input.subject),projectId=captureProjectCommand(ProjectIdentityScopeSchema.shape.projectId,input.projectId,'voice business project',1024);
    authorize(subject,this.options.tenantId,projectId,permission);
    const actual=await resolveProjectAuthority({identities:this.options.identities,subject,projectId,permission});
    return freeze({tenantId:this.options.tenantId,projectKey:projectId,subjectId:subject.userId,authorId:actual.principal.id,target:actual.versionKey});
  }
  async catalog(input:Context){
    return this.run('voice installed catalog',async()=>{
      const authority=await this.authority(input,'project:read');if(typeof this.options.profiles.list!=='function')throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice installed catalog unavailable');
      const installed=captureProjectCommand(VoiceCastingInstalledCatalogSchema,await this.options.profiles.list({tenantId:authority.tenantId,projectKey:authority.projectKey,subjectId:authority.subjectId}),'complete voice installed catalog',VOICE_CASTING_CATALOG_BYTES-8192);
      const body={contractVersion:1 as const,tenantId:authority.tenantId,projectKey:authority.projectKey,subjectId:authority.subjectId,authorId:authority.authorId,nativeTenantId:authority.target.tenantId,nativeProjectId:authority.target.projectId,preparationsEnabled:this.options.preparationsEnabled===true,launchesEnabled:this.options.launchesEnabled===true&&!!this.options.launches,selectionsEnabled:this.options.selectionAvailable?.({tenantId:authority.tenantId,projectKey:authority.projectKey,nativeTenantId:authority.target.tenantId,nativeProjectId:authority.target.projectId})===true,source:'installed_configuration' as const,generationState:'not_requested' as const,...installed};
      return captureProjectCommand(VoiceCastingCatalogSchema,{...body,digest:projectCommandDigest(body,VOICE_CASTING_CATALOG_BYTES)},'voice catalog response',VOICE_CASTING_CATALOG_BYTES);
    });
  }
  async prepare(input:Context&{command:unknown}){
    return this.run('voice candidate preparation',async()=>{
      const command=captureProjectCommand(VoiceCastingCommandSchema,input.command,'voice complete preparation command',VOICE_CASTING_COMMAND_BYTES),authority=await this.authority(input,'candidate:write'),key:VoiceCastingRecordKey={...authority,preparationId:command.preparationId};
      const commandDigest=projectCommandDigest(command,VOICE_CASTING_COMMAND_BYTES,'voice original preparation command');
      const original=(value:unknown)=>{const record=captureVoiceCastingRecord(value,key);if(record.preparation.commandDigest!==commandDigest)throw new ProjectApplicationError('CONFLICT','voice preparation identity reused with changed command');return voiceCastingReceipt(record);};
      const previous=await this.options.preparations.find(key);if(previous)return original(previous);
      if(this.options.preparationsEnabled!==true)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice new preparations disabled');
      try{
        const stored=await this.options.versions.read(authority.target);if(!stored)throw new ProjectApplicationError('NOT_FOUND','voice native project');
        const profile=await this.options.profiles.resolve({tenantId:authority.tenantId,projectKey:authority.projectKey,subjectId:authority.subjectId,profileId:command.profileId}),observedAt=this.options.now?.()??new Date().toISOString();
        const prepared=prepareVoiceCasting({...authority,stored,command,profile,observedAt,modes:this.options.modes});
        return original(await this.options.preparations.put(createVoiceCastingRecord({...prepared,createdAt:observedAt})));
      }catch(problem){const concurrent=await this.options.preparations.find(key);if(concurrent)return original(concurrent);throw problem;}
    });
  }
  async read(input:Context&{preparationId:string}){
    return this.run('voice original preparation read',async()=>{
      const preparationId=captureProjectCommand(VoiceCastingRecordKeySchema.shape.preparationId,input.preparationId,'voice preparation identity',1024),authority=await this.authority(input,'project:read'),key={...authority,preparationId},value=await this.options.preparations.find(key);
      if(!value)throw new ProjectApplicationError('NOT_FOUND','voice original preparation');return voiceCastingReceipt(captureVoiceCastingRecord(value,key));
    });
  }
  async launch(input:Context&{command:unknown}){
    return this.run('voice explicit original launch',async()=>{
      const command=captureProjectCommand(VoiceCastingLaunchCommandSchema,input.command,'voice explicit launch command',VOICE_CASTING_LAUNCH_BYTES),authority=await this.authority(input,'task:run'),key={...authority,preparationId:command.preparationId},store=this.options.launches;
      if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice launch storage unavailable');
      const original=(value:unknown)=>{const record=captureVoiceCastingLaunch(value,key);if(record.receipt.commandDigest!==voiceLaunchDigest(command))throw new ProjectApplicationError('CONFLICT','voice original launch command changed');return record.receipt;};
      const previous=await store.find(key);if(previous)return original(previous);
      if(this.options.launchesEnabled!==true)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice new launches disabled');
      try{return original(await store.start({key,command,createdAt:this.options.now?.()??new Date().toISOString()}));}
      catch(problem){const concurrent=await store.find(key);if(concurrent)return original(concurrent);throw problem;}
    });
  }
  async readLaunch(input:Context&{preparationId:string}){
    return this.run('voice original launch read',async()=>{
      const preparationId=captureProjectCommand(VoiceCastingRecordKeySchema.shape.preparationId,input.preparationId,'voice original launch identity',1024),authority=await this.authority(input,'project:read'),key={...authority,preparationId},store=this.options.launches;
      if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice launch read unavailable');const record=await store.find(key);if(!record)throw new ProjectApplicationError('NOT_FOUND','voice original launch');return captureVoiceCastingLaunch(record,key).receipt;
    });
  }
  private async progressFor(key:VoiceCastingRecordKey){
    const store=this.options.progress;if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice progress reader unavailable');const value=captureProjectCommand(VoiceCastingProgressSchema,await store.read(key),'voice actual complete progress',VOICE_CASTING_PROGRESS_BYTES),ref=value.reference,{digest,...body}=value;
    if(ref.tenantId!==key.tenantId||ref.projectKey!==key.projectKey||ref.subjectId!==key.subjectId||ref.authorId!==key.authorId||ref.nativeTenantId!==key.target.tenantId||ref.nativeProjectId!==key.target.projectId||ref.preparationId!==key.preparationId||value.task.id!==voiceCastingTaskId(ref)||digest!==projectCommandDigest(body,VOICE_CASTING_PROGRESS_BYTES))throw new ProjectApplicationError('STORAGE_FAILED','voice progress original owner and digest');return value;
  }
  async readProgress(input:Context&{preparationId:string}){
    return this.run('voice task progress read',async()=>{const preparationId=captureProjectCommand(VoiceCastingRecordKeySchema.shape.preparationId,input.preparationId,'voice progress preparation ID',1024),authority=await this.authority(input,'project:read');return this.progressFor({...authority,preparationId});});
  }
  async readAudio(input:Context&{preparationId:string;candidateId:string;query:unknown}){
    return this.run('voice actual original audio read',async()=>{
      const preparationId=captureProjectCommand(VoiceCastingRecordKeySchema.shape.preparationId,input.preparationId,'voice audio original preparation',1024),candidateId=captureProjectCommand(VoiceCastingArchiveSchema.shape.candidateId,input.candidateId,'voice audio candidate',1024),query=captureProjectCommand(VoiceCastingAudioQuerySchema,input.query,'voice original audio query',1024),store=this.options.media;
      if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice audio reader unavailable');const authority=await this.authority(input,'project:read'),progress=await this.progressFor({...authority,preparationId}),expected=progress.candidates.find(value=>value.id===candidateId)?.archive;
      if(!expected)throw new ProjectApplicationError('NOT_FOUND','voice completed original archive');if(expected.digest!==query.archiveDigest)throw new ProjectApplicationError('CONFLICT','voice requested archive changed');
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
      try{
        const actual=await store.read({reference:progress.reference,taskId:progress.task.id,candidateId},controller.signal);if(!(actual.bytes instanceof Uint8Array)||actual.bytes.byteLength!==expected.bytes||actual.bytes.byteLength<44||actual.bytes.byteLength>VOICE_CASTING_MEDIA_BYTES)throw new ProjectApplicationError('STORAGE_FAILED','voice actual audio byte budget');
        const bytes=Buffer.from(actual.bytes),receipt=captureProjectCommand(VoiceCastingArchiveSchema,actual.receipt,'voice actual audio archive receipt',32_768),{digest,...body}=receipt,audio=probeVoiceCastingWav(bytes);
        if(digest!==expected.digest||digest!==projectCommandDigest(body,32_768)||receipt.taskId!==progress.task.id||receipt.candidateId!==candidateId||projectCommandDigest(receipt.reference,8192)!==projectCommandDigest(progress.reference,8192)||receipt.media.sha256!==expected.sha256||receipt.media.bytes!==expected.bytes||projectCommandDigest(receipt.media.audio,4096)!==projectCommandDigest(expected.audio,4096)||projectCommandDigest(audio,4096)!==projectCommandDigest(expected.audio,4096)||receipt.specification!==expected.specification||projectCommandDigest(receipt.reasons,4096)!==projectCommandDigest(expected.reasons,4096)||receipt.archivedAt!==expected.archivedAt)throw new ProjectApplicationError('STORAGE_FAILED','voice actual original WAV and receipt');
        controller.signal.throwIfAborted();return {bytes,mime:'audio/wav' as const,candidateId,archiveDigest:receipt.digest};
      }finally{clearTimeout(timer);}
    });
  }
}
