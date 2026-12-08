import type {Pool} from 'pg';
import {VoiceCastingMaterializationCommandSchema,VoiceCastingMaterializationReceiptSchema,VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES,VOICE_CASTING_MATERIALIZATION_RECEIPT_BYTES,type VoiceCastingMaterializationCommand} from '@camery/ir/voice-casting-materialization';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {PostgresVoiceCastingProgressStore} from './voice-casting-progress.js';
import {PostgresVoiceCastingMediaReader} from './voice-casting-media.js';
import {LocalVoiceCastingMaterializationFiles} from './voice-casting-materialization-files.js';

const hash=(value:unknown)=>projectCommandDigest(value,32_768,'voice selected file binding');
/** Explicit actual completed journal + original blob → observed project file. No native creation, lock or adoption. */
export class PostgresVoiceCastingMaterializer{
  private readonly tenantId:string;
  private readonly progress:PostgresVoiceCastingProgressStore;
  private readonly media:PostgresVoiceCastingMediaReader;
  private readonly files:LocalVoiceCastingMaterializationFiles['materialize'];
  constructor(pool:Pool,tenantInput:string,files:LocalVoiceCastingMaterializationFiles){this.tenantId=captureProjectCommand(VoiceCastingMaterializationCommandSchema.shape.reference.shape.tenantId,tenantInput,'voice materializer installed tenant',1024);this.progress=new PostgresVoiceCastingProgressStore(pool,this.tenantId);this.media=new PostgresVoiceCastingMediaReader(pool,this.tenantId);this.files=files.materialize.bind(files);}
  async materialize(input:VoiceCastingMaterializationCommand,signal:AbortSignal){
    const command=captureProjectCommand(VoiceCastingMaterializationCommandSchema,input,'voice selected candidate command',VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES),ref=command.reference;signal.throwIfAborted();if(ref.tenantId!==this.tenantId)throw new ProjectApplicationError('CONFLICT','voice selected file configured tenant');
    const progress=await this.progress.read({tenantId:ref.tenantId,projectKey:ref.projectKey,preparationId:ref.preparationId,subjectId:ref.subjectId,authorId:ref.authorId,target:{tenantId:ref.nativeTenantId,projectId:ref.nativeProjectId}}),expected=progress.candidates.find(value=>value.id===command.candidateId)?.archive;signal.throwIfAborted();if(hash(progress.reference)!==hash(ref)||!expected||expected.digest!==command.archiveDigest||expected.specification!=='matched'||expected.reasons.length!==0)throw new ProjectApplicationError('CONFLICT','voice selected original completed archive');
    const actual=await this.media.read({reference:ref,taskId:progress.task.id,candidateId:command.candidateId},signal);if(actual.receipt.digest!==expected.digest||actual.receipt.media.sha256!==expected.sha256||actual.receipt.media.bytes!==expected.bytes||hash(actual.receipt.media.audio)!==hash(expected.audio))throw new ProjectApplicationError('STORAGE_FAILED','voice selected actual original blob');
    const receipt=captureProjectCommand(VoiceCastingMaterializationReceiptSchema,await this.files(command,actual.receipt,actual.bytes,signal),'voice actual selected project file',VOICE_CASTING_MATERIALIZATION_RECEIPT_BYTES),{digest,...body}=receipt;if(hash(receipt.command)!==hash(command)||receipt.commandDigest!==hash(command)||receipt.taskId!==progress.task.id||receipt.file.sha256!==expected.sha256||receipt.bytes!==expected.bytes||hash(receipt.audio)!==hash(expected.audio)||digest!==hash(body))throw new ProjectApplicationError('STORAGE_FAILED','voice selected project file receipt binding');return receipt;
  }
}
