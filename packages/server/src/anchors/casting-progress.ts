import {z} from 'zod';
import type {Pool} from 'pg';
import {stepIdempotencyKey} from '@camery/durable';
import {AnchorCastingProgressSchema,ANCHOR_CASTING_PROGRESS_BYTES,type AnchorCastingProgress} from '@camery/ir/anchor-casting-progress';
import {ANCHOR_CASTING_WORKFLOW,ANCHOR_CASTING_WORKFLOW_VERSION} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CastingRecordKeySchema,type CastingRecordKey} from './casting-record.js';
import {readCastingPreparationInTransaction} from './casting-store.js';
import {readCastingLaunchInTransaction} from './casting-launch-store.js';
import {originalCastingLaunch,castingTaskId} from './casting-launch-record.js';
import {CastingConnectionBindingSchema,CastingPermitSchema,CastingPermitReleaseSchema,CastingSubmissionSchema,CastingTerminalSchema,CastingArchiveSchema,CastingReferenceTransferSchema} from './casting-execution.js';

type Step={step_key:string;kind:'replayable'|'external';status:'running'|'waiting'|'completed'|'failed'|'unknown';idempotency_key:string;output:unknown};
const Output=z.strictObject({state:z.enum(['archived','blocked']),preparationId:CastingRecordKeySchema.shape.preparationId,recordDigest:CastingArchiveSchema.shape.digest,candidateIds:z.array(CastingArchiveSchema.shape.candidateId).min(1).max(8)});
const hash=(input:unknown)=>projectCommandDigest(input,1_048_576,'casting journal observation identity');
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
function fail(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','casting progress '+detail);}
function checked<S extends z.ZodType<{digest:string}>>(schema:S,input:unknown):z.infer<S>{const value=captureProjectCommand(schema,input,'casting progress journal evidence',32_768),{digest,...body}=value;if(hash(body)!==digest)fail('journal output digest');return value;}

/** Read only: lock the exact task against task-first journal writes. No model, bytes, probe, adoption or settlement. */
export class PostgresCastingProgressStore{
  constructor(private readonly pool:Pool){}
  async read(input:CastingRecordKey):Promise<AnchorCastingProgress>{
    const key=captureProjectCommand(CastingRecordKeySchema,input,'casting progress original owner',4096);
    return projectCommandTransaction(this.pool,'casting actual task progress',async client=>{
      const record=await readCastingPreparationInTransaction(client,key),launch=await readCastingLaunchInTransaction(client,key);
      if(!record||!launch)throw new ProjectApplicationError('NOT_FOUND','casting original launched preparation');originalCastingLaunch(launch.receipt,record);
      const reference=launch.receipt.reference,taskId=castingTaskId(reference),taskKey={tenantId:key.tenantId,taskId},p=record.preparation;
      const tasks=await client.query<{workflow:string;version:number;max_attempts:number;input:unknown;status:AnchorCastingProgress['task']['status'];fence:number;attempts:number;output:unknown}>('SELECT workflow,version,max_attempts,input,status,fence,attempts,output FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2 FOR SHARE',[key.tenantId,taskId]),task=tasks.rows[0];
      if(tasks.rows.length!==1||!task||task.workflow!==ANCHOR_CASTING_WORKFLOW||task.version!==ANCHOR_CASTING_WORKFLOW_VERSION||task.max_attempts!==1||!same(task.input,reference))fail('actual original task');
      const rows=await client.query<Step>('SELECT step_key,kind,status,idempotency_key,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 ORDER BY position LIMIT 129',[key.tenantId,taskId]);if(rows.rows.length>128)fail('complete journal limit');
      const expected=new Map<string,Step['kind']>([['casting.connection','replayable']]);for(const ref of p.references)expected.set(`casting.reference.${ref.rank}`,'replayable');for(const candidate of p.candidates)for(const name of ['permit','submit','monitor','release','archive'])expected.set(`casting.candidate.${candidate.index}.${name}`,name==='permit'||name==='release'?'replayable':'external');
      const steps=new Map<string,Step>();for(const row of rows.rows){if(expected.get(row.step_key)!==row.kind||row.idempotency_key!==stepIdempotencyKey(taskKey,row.step_key)||steps.has(row.step_key))fail('versioned journal keys');steps.set(row.step_key,row);}
      const status=(name:string)=>steps.get(name)?.status??'not_recorded' as const,completed=(name:string)=>{const row=steps.get(name);return row?.status==='completed'?row:null;};
      const connection=completed('casting.connection'),binding=connection?checked(CastingConnectionBindingSchema,connection.output):null;
      if(binding&&(binding.tenantId!==key.tenantId||binding.projectKey!==key.projectKey||binding.connectionId!==p.profile.connectionId||binding.profileDigest!==record.execution.profileDigest||!same(binding.mode,p.profile.mode)))fail('original physical binding');
      const references=p.references.map(ref=>{
        const name=`casting.reference.${ref.rank}`,row=completed(name);if(row){const value=checked(CastingReferenceTransferSchema,row.output);if(!binding||value.taskId!==taskId||value.bindingDigest!==binding.digest||value.slot!==ref.slot||!same(value.asset,ref.asset)||value.plannedInputName!==ref.plannedInputName||value.sha256!==ref.asset.sha256)fail('original transfer evidence');}return {slot:ref.slot,rank:ref.rank,status:status(name)};
      });
      const candidates=p.candidates.map(candidate=>{
        const prefix=`casting.candidate.${candidate.index}.`,permitRow=completed(prefix+'permit'),submitRow=completed(prefix+'submit'),terminalRow=completed(prefix+'monitor'),releaseRow=completed(prefix+'release'),archiveRow=completed(prefix+'archive');
        const permit=permitRow?checked(CastingPermitSchema,permitRow.output):null,submission=submitRow?captureProjectCommand(CastingSubmissionSchema,submitRow.output,'casting recorded submission',8192):null,terminal=terminalRow?checked(CastingTerminalSchema,terminalRow.output):null,archive=archiveRow?checked(CastingArchiveSchema,archiveRow.output):null;
        if(permit&&(!binding||permit.taskId!==taskId||permit.candidateId!==candidate.id||permit.bindingDigest!==binding.digest))fail('original permit evidence');
        if(submission&&(!binding||!permit||submission.candidateId!==candidate.id||submission.requestDigest!==candidate.requestDigest||submission.bindingDigest!==binding.digest||submission.state==='submitted'&&(submission.callKey!==candidate.callKey||submission.stepKey!==submitRow!.idempotency_key)))fail('original submission evidence');
        if(terminal&&(!binding||submission?.state!=='submitted'||terminal.candidateId!==candidate.id||terminal.bindingDigest!==binding.digest||terminal.promptId!==submission.promptId||terminal.state==='remote_succeeded'&&(terminal.file===null||terminal.observedFiles!==1)||terminal.state!=='remote_succeeded'&&terminal.file!==null))fail('original remote terminal');
        if(releaseRow){const value=checked(CastingPermitReleaseSchema,releaseRow.output),evidence=value.reason==='not_submitted'&&submission?.state==='not_submitted'?submission:value.reason==='terminal'?terminal:null;if(!permit||!evidence||value.id!==permit.id||value.taskId!==taskId||value.candidateId!==candidate.id||value.bindingDigest!==permit.bindingDigest||value.evidenceDigest!==hash(evidence))fail('original release evidence');}
        if(archive&&(!binding||terminal?.state!=='remote_succeeded'||!releaseRow||archive.taskId!==taskId||archive.candidateId!==candidate.id||archive.requestDigest!==candidate.requestDigest||archive.bindingDigest!==binding.digest||archive.promptId!==terminal.promptId||!same(archive.remoteFile,terminal.file)||!same(archive.reference,reference)||archive.specification!==(archive.media.image.width===p.resolution.width&&archive.media.image.height===p.resolution.height?'matched':'mismatch')))fail('original archived journal evidence');
        return {id:candidate.id,index:candidate.index,seed:candidate.seed,steps:{permit:status(prefix+'permit'),submit:status(prefix+'submit'),monitor:status(prefix+'monitor'),release:status(prefix+'release'),archive:status(prefix+'archive')},submission:submission?{state:submission.state,reason:submission.state==='not_submitted'?submission.reason:null}:null,terminal:terminal?{state:terminal.state,observedFiles:terminal.observedFiles,reason:terminal.reason}:null,archive:archive?{evidence:'journal_archive' as const,digest:archive.digest,sha256:archive.media.sha256,bytes:archive.media.bytes,image:archive.media.image,specification:archive.specification,archivedAt:archive.archivedAt,availability:'not_loaded' as const}:null};
      });
      let workflowResult:'archived'|'blocked'|null=null;
      if(task.status==='succeeded'){const output=captureProjectCommand(Output,task.output,'casting actual workflow result',8192);if(output.preparationId!==key.preparationId||output.recordDigest!==record.recordDigest||!same(output.candidateIds,p.candidates.map(value=>value.id))||output.state!==(candidates.every(value=>value.archive?.specification==='matched')?'archived':'blocked'))fail('complete workflow output');workflowResult=output.state;}
      const time=await client.query<{observed_at:string}>(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS observed_at`);if(time.rows.length!==1)fail('observation clock');
      const body={contractVersion:1 as const,reference,observedAt:time.rows[0]!.observed_at,consistency:'task_locked_journal' as const,task:{id:taskId,status:task.status,fence:task.fence,attempts:task.attempts,workflowResult},connection:status('casting.connection'),references,candidates,budget:{currentState:'not_loaded' as const},adoption:'not_loaded' as const};
      return captureProjectCommand(AnchorCastingProgressSchema,{...body,digest:projectCommandDigest(body,ANCHOR_CASTING_PROGRESS_BYTES)},'casting complete journal observation',ANCHOR_CASTING_PROGRESS_BYTES);
    });
  }
}
