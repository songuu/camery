import {realpath,stat,lstat,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {Asset} from '@camery/ir';
import {VoiceCastingMaterializationCommandSchema,VoiceCastingMaterializationReceiptSchema,VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES,VOICE_CASTING_MATERIALIZATION_RECEIPT_BYTES,type VoiceCastingMaterializationCommand,type VoiceCastingMaterializationReceipt} from '@camery/ir/voice-casting-materialization';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingArchiveSchema,type VoiceCastingArchive} from './voice-casting-execution.js';
import {voiceCastingTaskId} from './voice-casting-launch-record.js';
import {VoiceCastingReferenceFilesSchema,LocalVoiceCastingReferenceFiles,type VoiceCastingReferenceFiles} from './voice-casting-reference-files.js';
import {probeVoiceCastingWav} from './voice-casting-audio.js';
import {publishCastingFile} from './casting-file-publication.js';

const hash=(value:unknown)=>projectCommandDigest(value,32_768,'voice selected project file identity');
function fail(code:'CONFLICT'|'STORAGE_FAILED'|'SOURCE_POLICY_MISSING'|'INVALID_INPUT',detail:string):never{throw new ProjectApplicationError(code,'voice materialization '+detail);}
function code(problem:unknown):unknown{try{if(problem&&typeof problem==='object'){const value=Object.getOwnPropertyDescriptor(problem,'code');if(value&&'value'in value)return value.value;}}catch{/* Do not expose host paths or native diagnostics. */}return undefined;}
function inside(root:string,file:string){const relative=path.relative(root,file);return relative!==''&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);}
/** Host-owned original audio files. Constructor performs no filesystem operation and files are never overwritten. */
export class LocalVoiceCastingMaterializationFiles{
  private readonly config:VoiceCastingReferenceFiles;
  private readonly reader:LocalVoiceCastingReferenceFiles;
  constructor(input:VoiceCastingReferenceFiles){this.config=captureProjectCommand(VoiceCastingReferenceFilesSchema,input,'voice selected project roots',1_048_576);this.reader=new LocalVoiceCastingReferenceFiles(this.config);}
  private async directory(parent:string,name:string,root:string,signal:AbortSignal){signal.throwIfAborted();const target=path.join(parent,name);try{await mkdir(target);}catch(problem){if(code(problem)!=='EEXIST')throw problem;}const meta=await lstat(target),actual=await realpath(target);if(!meta.isDirectory()||meta.isSymbolicLink()||!inside(root,actual))fail('CONFLICT','generated directory identity');signal.throwIfAborted();return actual;}
  private async exists(file:string){try{await lstat(file);return true;}catch(problem){if(code(problem)==='ENOENT')return false;throw problem;}}
  async assertAvailable(input:VoiceCastingMaterializationReceipt,signal:AbortSignal):Promise<void>{
    const receipt=captureProjectCommand(VoiceCastingMaterializationReceiptSchema,input,'voice selected file adoption receipt',VOICE_CASTING_MATERIALIZATION_RECEIPT_BYTES),{digest,...body}=receipt,command=receipt.command,ref=command.reference,root=this.config.projects.find(value=>value.projectKey===ref.projectKey&&value.nativeTenantId===ref.nativeTenantId&&value.nativeProjectId===ref.nativeProjectId);
    if(ref.tenantId!==this.config.tenantId||!root||digest!==hash(body)||receipt.commandDigest!==hash(command)||receipt.taskId!==voiceCastingTaskId(ref)||receipt.storageConfigurationDigest!==hash({schema:this.config.schema,tenantId:this.config.tenantId,project:root}))fail('CONFLICT','original installed file receipt');
    const descriptor=Asset.parse({id:command.assetId,version:1,description:`Original voice candidate ${command.candidateId}`,media_type:'audio',origin:'generated',consent_ref:null,status:'ready',file:receipt.file}),audio=probeVoiceCastingWav(await this.reader.read(ref,descriptor,signal));if(hash(audio)!==hash(receipt.audio))fail('CONFLICT','actual selected file PCM and SHA');signal.throwIfAborted();
  }
  async materialize(commandInput:VoiceCastingMaterializationCommand,archiveInput:VoiceCastingArchive,inputBytes:Uint8Array,signal:AbortSignal):Promise<VoiceCastingMaterializationReceipt>{
    const command=captureProjectCommand(VoiceCastingMaterializationCommandSchema,commandInput,'voice selected project file command',VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES),archive=captureProjectCommand(VoiceCastingArchiveSchema,archiveInput,'voice original selected archive',32_768),{digest,...archiveBody}=archive,ref=command.reference;
    if(!(inputBytes instanceof Uint8Array)||inputBytes.byteLength<44||inputBytes.byteLength>67_108_864)fail('INVALID_INPUT','bounded original WAV bytes');const bytes=new Uint8Array(inputBytes),audio=probeVoiceCastingWav(bytes);
    if(ref.tenantId!==this.config.tenantId||archive.digest!==command.archiveDigest||digest!==hash(archiveBody)||hash(archive.reference)!==hash(ref)||archive.taskId!==voiceCastingTaskId(ref)||archive.candidateId!==command.candidateId||archive.specification!=='matched'||archive.reasons.length!==0||hash(audio)!==hash(archive.media.audio)||audio.peakMagnitude===0)fail('CONFLICT','original selected matched archive and actual WAV');
    const root=this.config.projects.find(value=>value.projectKey===ref.projectKey&&value.nativeTenantId===ref.nativeTenantId&&value.nativeProjectId===ref.nativeProjectId);if(!root)fail('SOURCE_POLICY_MISSING','explicit native audio project directory required');
    const relative=`camery-voice/${audio.sha256.slice(0,2)}/${audio.sha256}.wav`,descriptor=Asset.parse({id:command.assetId,version:1,description:`Original voice candidate ${command.candidateId}`,media_type:'audio',origin:'generated',consent_ref:null,status:'ready',file:{path:relative,sha256:audio.sha256,mime_type:'audio/wav'}});signal.throwIfAborted();
    try{
      const actualRoot=await realpath(root.directory);if(!(await stat(actualRoot)).isDirectory())fail('SOURCE_POLICY_MISSING','installed project directory');const first=await this.directory(actualRoot,'camery-voice',actualRoot,signal),shard=await this.directory(first,audio.sha256.slice(0,2),actualRoot,signal),destination=path.join(shard,`${audio.sha256}.wav`);if(!inside(actualRoot,destination))fail('CONFLICT','project audio destination');
      if(!await this.exists(destination))await publishCastingFile(destination,bytes,actualRoot,signal);const actual=probeVoiceCastingWav(await this.reader.read(ref,descriptor,signal));if(hash(actual)!==hash(audio))fail('CONFLICT','existing original project audio differs');
      const body={contractVersion:1 as const,command,commandDigest:hash(command),taskId:archive.taskId,storage:'project_asset_files' as const,storageConfigurationDigest:hash({schema:this.config.schema,tenantId:this.config.tenantId,project:root}),file:descriptor.file!,bytes:actual.bytes,audio:actual,materializationState:'file_observed' as const,nativeEffect:'not_requested' as const,adoptionEffect:'not_requested' as const};return captureProjectCommand(VoiceCastingMaterializationReceiptSchema,{...body,digest:hash(body)},'voice observed project audio file',VOICE_CASTING_MATERIALIZATION_RECEIPT_BYTES);
    }catch(problem){if(signal.aborted)signal.throwIfAborted();if(problem instanceof ProjectApplicationError)throw problem;fail('STORAGE_FAILED','original project audio publication or readback');}
  }
}
