import {z} from 'zod';
import type {Pool} from 'pg';
import {stepIdempotencyKey} from '@camery/durable';
import {VoiceCastingProgressSchema,VOICE_CASTING_PROGRESS_BYTES,type VoiceCastingProgress} from '@camery/ir/voice-casting-progress';
import {VOICE_CASTING_WORKFLOW,VOICE_CASTING_WORKFLOW_VERSION} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectCommandTransaction} from '../projects/project-command-transaction.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {VoiceCastingRecordKeySchema,type VoiceCastingRecordKey} from './voice-casting-record.js';
import {readVoiceCastingPreparationInTransaction} from './voice-casting-store.js';
import {readVoiceCastingLaunchInTransaction} from './voice-casting-launch-store.js';
import {originalVoiceCastingLaunch,voiceCastingTaskId} from './voice-casting-launch-record.js';
import {VoiceCastingTerminalSchema} from './voice-casting-output.js';
import {voiceCastingAudioSpecification} from './voice-casting-audio.js';
import {VoiceCastingConnectionBindingSchema,VoiceCastingPermitSchema,VoiceCastingPermitReleaseSchema,VoiceCastingSubmissionSchema,VoiceCastingArchiveSchema,VoiceCastingReferenceTransferSchema} from './voice-casting-execution.js';

type Step={step_key:string;kind:'replayable'|'external';status:'running'|'waiting'|'completed'|'failed'|'unknown';idempotency_key:string;input:unknown;output:unknown};
const Output=z.strictObject({state:z.enum(['archived','blocked']),preparationId:VoiceCastingRecordKeySchema.shape.preparationId,recordDigest:VoiceCastingArchiveSchema.shape.digest,candidateIds:z.array(VoiceCastingArchiveSchema.shape.candidateId).min(1).max(8)});
const hash=(input:unknown)=>projectCommandDigest(input,1_048_576,'voice journal observation identity');
const same=(a:unknown,b:unknown)=>hash(a)===hash(b);
function fail(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','voice progress '+detail);}
function checked<S extends z.ZodType<{digest:string}>>(schema:S,input:unknown):z.infer<S>{const value=captureProjectCommand(schema,input,'voice progress journal evidence',32_768),{digest,...body}=value;if(hash(body)!==digest)fail('journal output digest');return value;}

/** Read only: lock the exact task against task-first journal writes. No model, bytes, probe, adoption or settlement. */
export class PostgresVoiceCastingProgressStore{
  private readonly tenantId:string;
  constructor(private readonly pool:Pool,tenantId:string){this.tenantId=captureProjectCommand(VoiceCastingRecordKeySchema.shape.tenantId,tenantId,'voice progress installed tenant',1024);}
  async read(input:VoiceCastingRecordKey):Promise<VoiceCastingProgress>{
    const key=captureProjectCommand(VoiceCastingRecordKeySchema,input,'voice progress original owner',4096);if(key.tenantId!==this.tenantId)throw new ProjectApplicationError('NOT_FOUND','voice progress installed tenant');
    return projectCommandTransaction(this.pool,'voice actual task progress',async client=>{
      const record=await readVoiceCastingPreparationInTransaction(client,key),launch=await readVoiceCastingLaunchInTransaction(client,key);
      if(!record||!launch)throw new ProjectApplicationError('NOT_FOUND','casting original launched preparation');originalVoiceCastingLaunch(launch.receipt,record);
      const reference=launch.receipt.reference,taskId=voiceCastingTaskId(reference),taskKey={tenantId:key.tenantId,taskId},p=record.preparation;
      const tasks=await client.query<{workflow:string;version:number;max_attempts:number;input:unknown;status:VoiceCastingProgress['task']['status'];fence:number;attempts:number;output:unknown}>('SELECT workflow,version,max_attempts,input,status,fence,attempts,output FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2 FOR SHARE',[key.tenantId,taskId]),task=tasks.rows[0];
      if(tasks.rows.length!==1||!task||task.workflow!==VOICE_CASTING_WORKFLOW||task.version!==VOICE_CASTING_WORKFLOW_VERSION||task.max_attempts!==1||!same(task.input,reference))fail('actual original task');
      const rows=await client.query<Step>('SELECT step_key,kind,status,idempotency_key,input,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 ORDER BY position LIMIT 129',[key.tenantId,taskId]);if(rows.rows.length>128)fail('complete journal limit');
      const expected=new Map<string,Step['kind']>([['voice.connection','replayable']]);for(const ref of p.references)expected.set(`voice.reference.${ref.rank}`,'replayable');for(const candidate of p.candidates)for(const name of ['permit','submit','monitor','release','archive'])expected.set(`voice.candidate.${candidate.index}.${name}`,name==='permit'||name==='release'?'replayable':'external');
      const steps=new Map<string,Step>();for(const row of rows.rows){if(expected.get(row.step_key)!==row.kind||row.idempotency_key!==stepIdempotencyKey(taskKey,row.step_key)||steps.has(row.step_key))fail('versioned journal keys');steps.set(row.step_key,row);}
      const status=(name:string)=>steps.get(name)?.status??'not_recorded' as const,completed=(name:string)=>{const row=steps.get(name);return row?.status==='completed'?row:null;};
      const connection=completed('voice.connection'),binding=connection?checked(VoiceCastingConnectionBindingSchema,connection.output):null;
      if(steps.has('voice.connection')&&!same(steps.get('voice.connection')!.input,{reference,profileDigest:record.execution.profileDigest}))fail('original connection input');
      if(binding&&(binding.tenantId!==key.tenantId||binding.projectKey!==key.projectKey||binding.connectionId!==p.profile.connectionId||binding.profileDigest!==record.execution.profileDigest||!same(binding.mode,p.profile.mode)))fail('original physical binding');
      const transferDigests:string[]=[];
      const references=p.references.map(ref=>{
        const name=`voice.reference.${ref.rank}`,row=completed(name),step=steps.get(name);if(step&&(!binding||!same(step.input,{reference,bindingDigest:binding.digest,asset:ref})))fail('original reference input');if(row){const value=checked(VoiceCastingReferenceTransferSchema,row.output);if(!binding||value.taskId!==taskId||value.bindingDigest!==binding.digest||value.role!==ref.role||value.rank!==ref.rank||value.slot!==ref.slot||!same(value.asset,ref.asset)||value.plannedInputName!==ref.plannedInputName||value.sha256!==ref.asset.sha256)fail('original transfer evidence');transferDigests.push(value.digest);}return {role:ref.role,slot:ref.slot,rank:ref.rank,status:status(name)};
      });
      let stopReason:string|null=null;
      const candidates=p.candidates.map(candidate=>{
        const prefix=`voice.candidate.${candidate.index}.`,permitRow=completed(prefix+'permit'),submitRow=completed(prefix+'submit'),terminalRow=completed(prefix+'monitor'),releaseRow=completed(prefix+'release'),archiveRow=completed(prefix+'archive');
        const permit=permitRow?checked(VoiceCastingPermitSchema,permitRow.output):null,submission=submitRow?captureProjectCommand(VoiceCastingSubmissionSchema,submitRow.output,'voice recorded submission',8192):null,terminal=terminalRow?checked(VoiceCastingTerminalSchema,terminalRow.output):null,archive=archiveRow?checked(VoiceCastingArchiveSchema,archiveRow.output):null;
        const permitStep=steps.get(prefix+'permit'),submitStep=steps.get(prefix+'submit'),monitorStep=steps.get(prefix+'monitor'),releaseStep=steps.get(prefix+'release'),archiveStep=steps.get(prefix+'archive'),base={reference,candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding?.digest??null};
        if((permitStep||submitStep||monitorStep||releaseStep||archiveStep)&&(!binding||transferDigests.length!==p.references.length))fail('complete connection and reference inputs');
        if(permitStep&&!same(permitStep.input,base)||submitStep&&(!permit||!same(submitStep.input,{...base,callKey:candidate.callKey,compiledWorkflowDigest:candidate.compiledWorkflowDigest,transfers:transferDigests,priorStopReason:stopReason})))fail('original permit and submit inputs');
        if(monitorStep&&(submission?.state!=='submitted'||!same(monitorStep.input,{submission,bindingDigest:binding?.digest})))fail('original monitor input');
        if(releaseStep&&(!permit||!(submission?.state==='not_submitted'||terminal)||!same(releaseStep.input,submission?.state==='not_submitted'?{permit,submission}:{permit,terminal})))fail('original release input');
        if(archiveStep&&(terminal?.state!=='remote_succeeded'||!releaseRow||!same(archiveStep.input,{...base,terminalDigest:terminal.digest})))fail('original archive input');
        if(permit&&(!binding||permit.taskId!==taskId||permit.candidateId!==candidate.id||permit.bindingDigest!==binding.digest))fail('original permit evidence');
        if(submission&&(!binding||!permit||submission.candidateId!==candidate.id||submission.requestDigest!==candidate.requestDigest||submission.bindingDigest!==binding.digest||submission.state==='submitted'&&(submission.callKey!==candidate.callKey||submission.stepKey!==submitRow!.idempotency_key)))fail('original submission evidence');
        if(terminal&&(!binding||submission?.state!=='submitted'||terminal.candidateId!==candidate.id||terminal.requestDigest!==candidate.requestDigest||terminal.outputNodeId!==p.profile.outputNodeId||terminal.bindingDigest!==binding.digest||terminal.promptId!==submission.promptId||terminal.state==='remote_succeeded'&&(terminal.file===null||terminal.observedAudio!==1)||terminal.state!=='remote_succeeded'&&terminal.file!==null))fail('original remote terminal');
        if(releaseRow){const value=checked(VoiceCastingPermitReleaseSchema,releaseRow.output),evidence=value.reason==='not_submitted'&&submission?.state==='not_submitted'?submission:value.reason==='terminal'?terminal:null;if(!permit||!evidence||value.id!==permit.id||value.taskId!==taskId||value.candidateId!==candidate.id||value.bindingDigest!==permit.bindingDigest||value.evidenceDigest!==hash(evidence))fail('original release evidence');}
        if(archive&&(!binding||terminal?.state!=='remote_succeeded'||!releaseRow||archive.taskId!==taskId||archive.candidateId!==candidate.id||archive.requestDigest!==candidate.requestDigest||archive.bindingDigest!==binding.digest||archive.promptId!==terminal.promptId||archive.outputNodeId!==terminal.outputNodeId||!same(archive.remoteFile,terminal.file)||!same(archive.reference,reference)||archive.specification!==voiceCastingAudioSpecification(archive.media.audio,p.audio).specification||!same(archive.reasons,voiceCastingAudioSpecification(archive.media.audio,p.audio).reasons)))fail('original archived journal evidence');
        if(submission?.state==='not_submitted')stopReason='PRIOR_NOT_SUBMITTED';else if(terminal?.state==='rejected_output')stopReason='PRIOR_OUTPUT_CONTRACT_MISMATCH';else if(archive?.specification==='mismatch')stopReason='PRIOR_OUTPUT_SPECIFICATION_MISMATCH';
        return {id:candidate.id,index:candidate.index,seed:candidate.seed,steps:{permit:status(prefix+'permit'),submit:status(prefix+'submit'),monitor:status(prefix+'monitor'),release:status(prefix+'release'),archive:status(prefix+'archive')},submission:submission?{state:submission.state,reason:submission.state==='not_submitted'?submission.reason:null}:null,terminal:terminal?{state:terminal.state,observedAudio:terminal.observedAudio,reason:terminal.reason}:null,archive:archive?{evidence:'journal_archive' as const,digest:archive.digest,sha256:archive.media.sha256,bytes:archive.media.bytes,audio:archive.media.audio,specification:archive.specification,reasons:archive.reasons,archivedAt:archive.archivedAt,availability:'not_loaded' as const}:null};
      });
      let workflowResult:'archived'|'blocked'|null=null;
      if(task.status==='succeeded'){const output=captureProjectCommand(Output,task.output,'voice actual workflow result',8192);if(output.preparationId!==key.preparationId||output.recordDigest!==record.recordDigest||!same(output.candidateIds,p.candidates.map(value=>value.id))||output.state!==(candidates.every(value=>value.archive?.specification==='matched')?'archived':'blocked'))fail('complete workflow output');workflowResult=output.state;}
      const time=await client.query<{observed_at:string}>(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS observed_at`);if(time.rows.length!==1)fail('observation clock');
      const body={contractVersion:1 as const,reference,observedAt:time.rows[0]!.observed_at,consistency:'task_locked_journal' as const,task:{id:taskId,status:task.status,fence:task.fence,attempts:task.attempts,workflowResult},connection:status('voice.connection'),references,candidates,budget:{currentState:'not_loaded' as const},adoption:'not_loaded' as const};
      return captureProjectCommand(VoiceCastingProgressSchema,{...body,digest:projectCommandDigest(body,VOICE_CASTING_PROGRESS_BYTES)},'voice complete journal observation',VOICE_CASTING_PROGRESS_BYTES);
    });
  }
}
