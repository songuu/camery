import {open,realpath,stat,lstat,mkdir,link,unlink,type FileHandle} from 'node:fs/promises';
import type {BigIntStats} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {Asset} from '@camery/ir';
import {CastingMaterializationCommandSchema,CastingMaterializationReceiptSchema,CASTING_MATERIALIZATION_COMMAND_BYTES,CASTING_MATERIALIZATION_RECEIPT_BYTES,type CastingMaterializationCommand,type CastingMaterializationReceipt} from '@camery/ir/anchor-casting-materialization';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CastingArchiveSchema,type CastingArchive} from './casting-execution.js';
import {castingTaskId} from './casting-launch-record.js';
import {CastingReferenceFilesSchema,LocalCastingReferenceFiles,type CastingReferenceFiles} from './casting-reference-files.js';

const hash=(input:unknown,bytes=32_768)=>projectCommandDigest(input,bytes,'casting project file identity'),sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function fail(code:'INVALID_INPUT'|'CONFLICT'|'STORAGE_FAILED'|'SOURCE_POLICY_MISSING',detail:string):never{throw new ProjectApplicationError(code,'casting materialization '+detail);}
function code(error:unknown):unknown{try{if(error&&typeof error==='object'){const descriptor=Object.getOwnPropertyDescriptor(error,'code');if(descriptor&&'value'in descriptor)return descriptor.value;}}catch{/* Never include native diagnostics or paths. */}return undefined;}
function inside(root:string,file:string){const relative=path.relative(root,file);return relative!==''&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);}
function identity(a:BigIntStats,b:BigIntStats){return a.ino>0n&&a.dev>=0n&&a.ino===b.ino&&a.dev===b.dev;}

/** Host-owned content-addressed files. Constructor has no filesystem operations; existing files are never overwritten. */
export class LocalCastingMaterializationFiles{
  private readonly config:Readonly<CastingReferenceFiles>;
  private readonly reader:LocalCastingReferenceFiles;
  constructor(input:CastingReferenceFiles){this.config=captureProjectCommand(CastingReferenceFilesSchema,input,'casting selected image project roots',1_048_576);this.reader=new LocalCastingReferenceFiles(this.config);}
  private async directory(parent:string,name:string,root:string,signal:AbortSignal){
    signal.throwIfAborted();const target=path.join(parent,name);
    try{await mkdir(target);}catch(error){if(code(error)!=='EEXIST')throw error;}
    const meta=await lstat(target),actual=await realpath(target);
    if(!meta.isDirectory()||meta.isSymbolicLink()||!inside(root,actual))fail('CONFLICT','generated directory identity');signal.throwIfAborted();return actual;
  }
  private async exists(file:string){try{await lstat(file);return true;}catch(error){if(code(error)==='ENOENT')return false;throw error;}}
  private async create(file:string,bytes:Buffer,root:string,signal:AbortSignal){
    const temporary=path.join(path.dirname(file),`.camery-${randomUUID()}.partial`);let handle:FileHandle|undefined,owned:BigIntStats|undefined,failed=false,failure:unknown,cleanupFailed=false;
    try{
      signal.throwIfAborted();handle=await open(temporary,'wx',0o600);owned=await handle.stat({bigint:true});if(!owned.isFile()||owned.ino<=0n||owned.dev<0n)fail('STORAGE_FAILED','staging file identity');
      const opened=await realpath(temporary);if(!inside(root,opened)||!identity(owned,await stat(opened,{bigint:true})))fail('CONFLICT','opened staging path identity');
      await handle.writeFile(bytes,{signal});signal.throwIfAborted();await handle.sync();await handle.close();handle=undefined;signal.throwIfAborted();
      const current=await lstat(temporary,{bigint:true}),parent=await realpath(path.dirname(file));if(!current.isFile()||current.isSymbolicLink()||!identity(owned,current)||current.size!==BigInt(bytes.length)||!inside(root,parent)||!inside(root,await realpath(temporary)))fail('CONFLICT','complete owned staging before publication');
      // A same-volume hard link publishes only complete bytes and fails if another writer already owns the final name.
      try{await link(temporary,file);}catch(error){if(code(error)!=='EEXIST')throw error;}
    }catch(error){failed=true;failure=error;}
    finally{
      if(handle)try{await handle.close();}catch{cleanupFailed=true;}
      if(owned)try{const actual=await lstat(temporary,{bigint:true});if(actual.isFile()&&!actual.isSymbolicLink()&&identity(owned,actual)&&inside(root,await realpath(temporary)))await unlink(temporary);else cleanupFailed=true;}catch(error){if(code(error)!=='ENOENT')cleanupFailed=true;}
    }
    if(failed)throw failure;if(cleanupFailed)fail('STORAGE_FAILED','owned staging cleanup');signal.throwIfAborted();
  }
  /** Shared physical publication; no fabricated casting task, native Asset write or automatic adoption. */
  async publishImage(input:{scope:{tenantId:string;projectKey:string;nativeTenantId:string;nativeProjectId:string};assetId:string;sha256:string;mime:'image/png'|'image/jpeg'|'image/webp';namespace:'camery-casting'|'camery-generation'},inputBytes:Uint8Array,signal:AbortSignal){
    const p=CastingReferenceFilesSchema.shape,scope=captureProjectCommand(z.strictObject({tenantId:p.tenantId,projectKey:p.projects.element.shape.projectKey,nativeTenantId:p.projects.element.shape.nativeTenantId,nativeProjectId:p.projects.element.shape.nativeProjectId}),input.scope,'published image owner',4096),namespace=captureProjectCommand(z.enum(['camery-casting','camery-generation']),input.namespace,'published image namespace',128);
    if(!(inputBytes instanceof Uint8Array)||inputBytes.byteLength===0||inputBytes.byteLength>67_108_864)fail('INVALID_INPUT','bounded published image bytes');const bytes=Buffer.from(inputBytes),root=this.config.projects.find(value=>value.projectKey===scope.projectKey&&value.nativeTenantId===scope.nativeTenantId&&value.nativeProjectId===scope.nativeProjectId);
    if(scope.tenantId!==this.config.tenantId||!root)fail('SOURCE_POLICY_MISSING','explicit published image project directory');
    const mime=captureProjectCommand(z.enum(['image/png','image/jpeg','image/webp']),input.mime,'published image MIME',128),digest=captureProjectCommand(z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),input.sha256,'published image SHA',128),extension=mime==='image/png'?'png':mime==='image/jpeg'?'jpg':'webp';if(sha(bytes)!==digest)fail('CONFLICT','published actual original image SHA');
    const relative=`${namespace}/${digest.slice(0,2)}/${digest}.${extension}`,descriptor=Asset.parse({id:input.assetId,version:1,description:'Observed original project image',media_type:'image',origin:'generated',consent_ref:null,status:'ready',file:{path:relative,sha256:digest,mime_type:mime}});
    signal.throwIfAborted();
    try{
      const actualRoot=await realpath(root.directory);if(!(await stat(actualRoot)).isDirectory())fail('SOURCE_POLICY_MISSING','installed project asset directory');
      const first=await this.directory(actualRoot,namespace,actualRoot,signal),shard=await this.directory(first,digest.slice(0,2),actualRoot,signal),destination=path.join(shard,`${digest}.${extension}`);if(!inside(actualRoot,destination))fail('CONFLICT','project asset destination');
      if(!await this.exists(destination))await this.create(destination,bytes,actualRoot,signal);
      const actual=await this.reader.readPinned(scope,descriptor,signal);if(actual.byteLength!==bytes.length||sha(actual)!==digest)fail('CONFLICT','existing project image differs');
      return {file:descriptor.file!,bytes:actual.byteLength,storageConfigurationDigest:hash({schema:this.config.schema,tenantId:this.config.tenantId,project:root})};
    }catch(error){if(signal.aborted)signal.throwIfAborted();if(error instanceof ProjectApplicationError)throw error;fail('STORAGE_FAILED','project image publication or readback');}
  }
  async assertPublishedImage(input:Parameters<LocalCastingMaterializationFiles['publishImage']>[0]&{storageConfigurationDigest:string;bytes:number;path:string},signal:AbortSignal){
    const scope=input.scope,root=this.config.projects.find(value=>value.projectKey===scope.projectKey&&value.nativeTenantId===scope.nativeTenantId&&value.nativeProjectId===scope.nativeProjectId),extension=input.mime==='image/png'?'png':input.mime==='image/jpeg'?'jpg':'webp';
    if(scope.tenantId!==this.config.tenantId||!root||input.storageConfigurationDigest!==hash({schema:this.config.schema,tenantId:this.config.tenantId,project:root})||input.path!==`${input.namespace}/${input.sha256.slice(0,2)}/${input.sha256}.${extension}`)fail('CONFLICT','original published image configuration');
    const descriptor=Asset.parse({id:input.assetId,version:1,description:'Observed original project image',media_type:'image',origin:'generated',consent_ref:null,status:'ready',file:{path:input.path,sha256:input.sha256,mime_type:input.mime}}),bytes=await this.reader.readPinned(scope,descriptor,signal);if(bytes.byteLength!==input.bytes||sha(bytes)!==input.sha256)fail('CONFLICT','actual published image bytes');signal.throwIfAborted();
  }
  /** Read-only adoption boundary. A supplied receipt is checked against the current installed root and actual file bytes. */
  async assertAvailable(input:CastingMaterializationReceipt,signal:AbortSignal):Promise<void>{
    const receipt=captureProjectCommand(CastingMaterializationReceiptSchema,input,'casting selected file adoption receipt',CASTING_MATERIALIZATION_RECEIPT_BYTES),{digest,...body}=receipt,command=receipt.command,ref=command.reference,root=this.config.projects.find(value=>value.projectKey===ref.projectKey&&value.nativeTenantId===ref.nativeTenantId&&value.nativeProjectId===ref.nativeProjectId),extension=receipt.image.mime==='image/png'?'png':receipt.image.mime==='image/jpeg'?'jpg':'webp';
    if(ref.tenantId!==this.config.tenantId||!root||digest!==hash(body)||receipt.commandDigest!==hash(command)||receipt.taskId!==castingTaskId(ref)||receipt.storageConfigurationDigest!==hash({schema:this.config.schema,tenantId:this.config.tenantId,project:root})||receipt.file.mime_type!==receipt.image.mime||receipt.file.path!==`camery-casting/${receipt.file.sha256.slice(0,2)}/${receipt.file.sha256}.${extension}`)fail('CONFLICT','original installed file receipt');
    const descriptor=Asset.parse({id:command.assetId,version:1,description:`Original casting candidate ${command.candidateId}`,media_type:'image',origin:'generated',consent_ref:null,status:'ready',file:receipt.file}),bytes=await this.reader.read(ref,descriptor,signal);if(bytes.byteLength!==receipt.bytes||sha(bytes)!==receipt.file.sha256)fail('CONFLICT','actual selected file bytes');signal.throwIfAborted();
  }
  async materialize(commandInput:CastingMaterializationCommand,archiveInput:CastingArchive,inputBytes:Uint8Array,signal:AbortSignal):Promise<CastingMaterializationReceipt>{
    const command=captureProjectCommand(CastingMaterializationCommandSchema,commandInput,'casting selected project file command',CASTING_MATERIALIZATION_COMMAND_BYTES),archive=captureProjectCommand(CastingArchiveSchema,archiveInput,'casting selected original archive',32_768),{digest,...archiveBody}=archive,ref=command.reference;
    if(!(inputBytes instanceof Uint8Array)||inputBytes.byteLength===0||inputBytes.byteLength>67_108_864)fail('INVALID_INPUT','bounded original bytes');const bytes=Buffer.from(inputBytes);
    if(ref.tenantId!==this.config.tenantId||archive.digest!==command.archiveDigest||digest!==hash(archiveBody)||hash(archive.reference)!==hash(ref)||archive.taskId!==castingTaskId(ref)||archive.candidateId!==command.candidateId||archive.specification!=='matched'||archive.media.bytes!==bytes.length||sha(bytes)!==archive.media.sha256)fail('CONFLICT','original selected archive and bytes');
    const actual=await this.publishImage({scope:{tenantId:ref.tenantId,projectKey:ref.projectKey,nativeTenantId:ref.nativeTenantId,nativeProjectId:ref.nativeProjectId},namespace:'camery-casting',assetId:command.assetId,sha256:archive.media.sha256,mime:archive.media.image.mime},bytes,signal);
    const body={contractVersion:1 as const,command,commandDigest:hash(command),taskId:archive.taskId,storage:'project_asset_files' as const,...actual,image:archive.media.image,materializationState:'file_observed' as const,nativeEffect:'not_requested' as const,adoptionEffect:'not_requested' as const};return captureProjectCommand(CastingMaterializationReceiptSchema,{...body,digest:hash(body)},'casting observed project asset file',CASTING_MATERIALIZATION_RECEIPT_BYTES);
  }
}
