import type {Pool} from 'pg';
import {CastingMaterializationCommandSchema,CastingMaterializationReceiptSchema,CASTING_MATERIALIZATION_COMMAND_BYTES,CASTING_MATERIALIZATION_RECEIPT_BYTES,type CastingMaterializationCommand} from '@camery/ir/anchor-casting-materialization';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {PostgresCastingProgressStore} from './casting-progress.js';
import {PostgresCastingMediaReader} from './casting-media.js';
import {LocalCastingMaterializationFiles} from './casting-materialization-files.js';

const hash=(input:unknown)=>projectCommandDigest(input,32_768,'casting selected file binding');
/** Explicit host operation: actual completed original journal + actual blob, then project-file publication. No native changes. */
export class PostgresCastingMaterializer{
  private readonly progress:PostgresCastingProgressStore;
  private readonly media:PostgresCastingMediaReader;
  private readonly files:LocalCastingMaterializationFiles['materialize'];
  constructor(pool:Pool,private readonly tenantId:string,files:LocalCastingMaterializationFiles){this.progress=new PostgresCastingProgressStore(pool);this.media=new PostgresCastingMediaReader(pool,tenantId);this.files=files.materialize.bind(files);}
  async materialize(input:CastingMaterializationCommand,signal:AbortSignal){
    const command=captureProjectCommand(CastingMaterializationCommandSchema,input,'casting selected candidate command',CASTING_MATERIALIZATION_COMMAND_BYTES),ref=command.reference;signal.throwIfAborted();
    if(ref.tenantId!==this.tenantId)throw new ProjectApplicationError('CONFLICT','casting selected file configured tenant');
    const progress=await this.progress.read({tenantId:ref.tenantId,projectKey:ref.projectKey,preparationId:ref.preparationId,subjectId:ref.subjectId,authorId:ref.authorId,target:{tenantId:ref.nativeTenantId,projectId:ref.nativeProjectId}}),candidate=progress.candidates.find(value=>value.id===command.candidateId),expected=candidate?.archive;signal.throwIfAborted();
    if(hash(progress.reference)!==hash(ref)||!expected||expected.digest!==command.archiveDigest||expected.specification!=='matched')throw new ProjectApplicationError('CONFLICT','casting selected original completed archive');
    const actual=await this.media.read({reference:ref,taskId:progress.task.id,candidateId:command.candidateId},signal);
    if(actual.receipt.digest!==expected.digest||actual.receipt.media.sha256!==expected.sha256||actual.receipt.media.bytes!==expected.bytes||hash(actual.receipt.media.image)!==hash(expected.image))throw new ProjectApplicationError('STORAGE_FAILED','casting selected actual original blob');
    const receipt=captureProjectCommand(CastingMaterializationReceiptSchema,await this.files(command,actual.receipt,actual.bytes,signal),'casting actual selected project file',CASTING_MATERIALIZATION_RECEIPT_BYTES),{digest,...body}=receipt;
    if(hash(receipt.command)!==hash(command)||receipt.commandDigest!==hash(command)||receipt.taskId!==progress.task.id||receipt.file.sha256!==expected.sha256||receipt.file.mime_type!==expected.image.mime||receipt.bytes!==expected.bytes||hash(receipt.image)!==hash(expected.image)||digest!==hash(body))throw new ProjectApplicationError('STORAGE_FAILED','casting selected project file receipt binding');return receipt;
  }
}
