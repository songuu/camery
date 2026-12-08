import type {Pool,PoolClient} from 'pg';
import {digest} from '@camery/methods';
import {StableId} from '@camery/ir';
import {GenerationScopeSchema,GenerationPreparationReceiptSchema,GENERATION_PREPARATION_RECEIPT_BYTES} from '@camery/ir/integration-generation';
import {GenerationTaskCursorSchema,GenerationTaskListSchema,GenerationTaskPageSchema,GenerationTaskSnapshotSchema,GenerationTaskWorkerSchema,GENERATION_TASK_QUERY_BYTES,GENERATION_TASK_PAGE_BYTES,GENERATION_TASK_SNAPSHOT_BYTES} from '@camery/ir/generation-tasks';
import {GenerationShotSourceSchema,GenerationShotQuerySchema,GenerationShotCursorSchema,GenerationShotDossierSchema,GENERATION_SHOT_QUERY_BYTES,GENERATION_SHOT_PAGE_BYTES,GENERATION_SHOT_PAGE_SIZE,type GenerationShotSource,type GenerationShotDossier} from '@camery/ir/generation-shot-dossier';
import type {PostgresGenerationSelections} from './generation-selection-store.js';
import {decodeBudgetProject,decodeBudgetAllocation,budgetTaskFingerprint} from '@camery/agents/node';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture,generationDigest,GenerationError} from './generation-data.js';
import {readGenerationJob,readGenerationPreparation,generationScopeValues,generationTaskInput,type GenerationScope} from './generation-store.js';
import {readGenerationProgressInTransaction} from './generation-execution-store.js';
import type {PostgresGenerationMediaStore} from './generation-media-store.js';
import type {GenerationJob} from '@camery/ir/integration-generation';
import {readGenerationResourceEvidence} from './generation-resource-evidence.js';
import type {PostgresGenerationTaskRecovery} from './generation-task-recovery.js';
import type {PostgresGenerationCancellation} from './generation-cancellation.js';
import {cancellationInstalled,readGenerationCancellation,generationCancellationView} from './generation-cancellation-data.js';
import {GenerationTaskEventCursorSchema,GenerationTaskEventHintSchema,generationTaskEventState,GENERATION_TASK_EVENT_TTL_MS,type GenerationTaskEventCursor,type GenerationTaskEventHint} from '@camery/ir/generation-task-events';

type TaskRow=Parameters<typeof budgetTaskFingerprint>[0]&{attempts:number;fence:number};
type AllocationRow=Parameters<typeof decodeBudgetAllocation>[0];
type ProjectRow=Parameters<typeof decodeBudgetProject>[0];
function bad(context:string):never{throw new GenerationError('STORAGE_FAILED','generation task observer '+context);}

/** Reads the existing ledgers only. No provider, file, lease, retry, queue or resource mutation. */
export class PostgresGenerationTasks{
  constructor(private readonly pool:Pool,private readonly media:Pick<PostgresGenerationMediaStore,'snapshotInTransaction'>,private readonly recovery?:Pick<PostgresGenerationTaskRecovery,'inspect'>,private readonly cancellations?:Pick<PostgresGenerationCancellation,'accepting'>,private readonly selections?:Pick<PostgresGenerationSelections,'pageInTransaction'>){}
  private async snapshot<T>(read:(client:PoolClient)=>Promise<T>):Promise<T>{
    let client:PoolClient;try{client=await this.pool.connect();}catch{throw new GenerationError('STORAGE_FAILED','generation task observer connection');}let broken=false;const onError=()=>{broken=true;};client.on('error',onError);
    try{await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await client.query("SET LOCAL statement_timeout='15s'");const value=await read(client);if(broken)bad('connection lost before read completion');await client.query('COMMIT');if(broken)bad('connection lost before readonly acknowledgement');return value;}
    catch(problem){try{await client.query('ROLLBACK');}catch{broken=true;}if(problem instanceof GenerationError)throw problem;throw new GenerationError('STORAGE_FAILED','generation task observer snapshot');}
    // oxlint-disable-next-line eslint/no-unsafe-finally -- Connection release failures must remain redacted as STORAGE_FAILED.
    finally{client.off('error',onError);try{client.release(broken);}catch{throw new GenerationError('STORAGE_FAILED','generation task observer connection release');}}
  }
  list(scopeInput:GenerationScope,input:unknown){const scope=generationCapture(GenerationScopeSchema,scopeInput,4096),query=generationCapture(GenerationTaskListSchema,input,GENERATION_TASK_QUERY_BYTES),cursor=query.cursor;
    if(cursor){const {digest:sha,...body}=cursor;if(!jsonEqual(cursor.scope,scope)||sha!==generationDigest(body,GENERATION_TASK_QUERY_BYTES)||cursor.after>cursor.ceiling)throw new GenerationError('CONFLICT','original author task page cursor');}
    return this.snapshot(async client=>{
      const rows=await client.query<{generation_id:string}>('SELECT generation_id FROM camery_integrations.generation_jobs WHERE tenant_id=$1 AND project_id=$2 AND subject_id=$3 AND ($4::text IS NULL OR generation_id COLLATE "C"<=$4 COLLATE "C") AND ($5::text IS NULL OR generation_id COLLATE "C"<$5 COLLATE "C") ORDER BY generation_id COLLATE "C" DESC LIMIT 21',[...generationScopeValues(scope),cursor?.ceiling??null,cursor?.after??null]);
      const items:GenerationJob[]=[];for(const row of rows.rows.slice(0,20)){const value=await readGenerationJob(client,scope,row.generation_id);if(!value)bad('job disappeared in readonly snapshot');items.push(value);}
      const ceiling=cursor?.ceiling??items[0]?.generationId??null,last=items.at(-1),body=last&&ceiling?{scope,ceiling,after:last.generationId}:null,next=rows.rows.length>20&&body?generationCapture(GenerationTaskCursorSchema,{...body,digest:generationDigest(body,GENERATION_TASK_QUERY_BYTES)},GENERATION_TASK_QUERY_BYTES):null;
      return generationCapture(GenerationTaskPageSchema,{contractVersion:1,scope,queryDigest:generationDigest({scope,query},8192),ceiling,items,next,meaning:'owned_generation_jobs_live_seek_only'},GENERATION_TASK_PAGE_BYTES);
    });
  }
  read(scopeInput:GenerationScope,idInput:string){const scope=generationCapture(GenerationScopeSchema,scopeInput,4096),id=generationCapture(StableId,idInput,128);return this.snapshot(client=>this.readInTransaction(client,scope,id));}
  private async shotSource(client:PoolClient,scope:GenerationScope,generationId:string){
    const job=await readGenerationJob(client,scope,generationId);if(!job)throw new GenerationError('NOT_FOUND','owned shot dossier anchor');const prepared=await readGenerationPreparation(client,scope,job.preparationId);if(!prepared||prepared.requestDigest!==job.requestDigest)bad('shot dossier preparation');
    const link=prepared.input.source,c=link.command,p=prepared.command;
    if(!jsonEqual(link.ownerScope,scope)||c.linkId!==p.linkId||c.draftId!==p.draftId||c.expectedDraftRevision!==p.draftRevision||link.commandDigest!==p.linkCommandDigest||c.compiledDigest!==p.compiledDigest||c.prepareKey!==prepared.prepareKey||!jsonEqual(c.query.mode,p.connection.mode))bad('shot dossier original link');
    const source=generationCapture(GenerationShotSourceSchema,{target:link.target,shot:c.query.shot,contextDigest:c.query.contextDigest,draftId:c.draftId,draftRevision:c.expectedDraftRevision,bodyDigest:c.bodyDigest,linkId:c.linkId},8192);return {generationId,source};
  }
  shotDossier(scopeInput:GenerationScope,targetInput:GenerationShotSource['target'],input:unknown){
    const scope=generationCapture(GenerationScopeSchema,scopeInput,4096),target=generationCapture(GenerationShotSourceSchema.shape.target,targetInput,4096),query=generationCapture(GenerationShotQuerySchema,input,GENERATION_SHOT_QUERY_BYTES),cursor=query.cursor,reader=this.selections;if(!reader)throw new GenerationError('CONFLICT','shot dossier media reader unavailable');
    return this.snapshot(async client=>{
      if((await client.query('SELECT version FROM camery_integrations.migrations WHERE version=9')).rows.length!==1)throw new GenerationError('CONFLICT','shot dossier source index not installed');
      const anchor=await this.shotSource(client,scope,query.anchorGenerationId);if(!jsonEqual(anchor.source.target,target))throw new GenerationError('CONFLICT','shot dossier current project mapping');
      if(cursor){const {digest:sha,...body}=cursor;if(!jsonEqual(cursor.scope,scope)||cursor.anchorGenerationId!==query.anchorGenerationId||!jsonEqual(cursor.target,target)||cursor.shotId!==anchor.source.shot.id||cursor.after>cursor.ceiling||sha!==generationDigest(body,GENERATION_SHOT_QUERY_BYTES))throw new GenerationError('CONFLICT','shot dossier original cursor');}
      // Filter frozen preparation sources, not a mutable current draft or a guessed media association.
      const rows=await client.query<{generation_id:string}>(`SELECT j.generation_id FROM camery_integrations.generation_jobs j JOIN camery_integrations.preparations p ON p.tenant_id=j.tenant_id AND p.project_id=j.project_id AND p.subject_id=j.subject_id AND p.preparation_id=j.preparation_id WHERE j.tenant_id=$1 AND j.project_id=$2 AND j.subject_id=$3 AND p.record#>>'{input,source,target,tenantId}'=$4 AND p.record#>>'{input,source,target,projectId}'=$5 AND p.record#>>'{input,source,command,query,shot,id}'=$6 AND ($7::text IS NULL OR j.generation_id COLLATE "C"<=$7 COLLATE "C") AND ($8::text IS NULL OR j.generation_id COLLATE "C"<$8 COLLATE "C") ORDER BY j.generation_id COLLATE "C" DESC LIMIT 5`,[...generationScopeValues(scope),target.tenantId,target.projectId,anchor.source.shot.id,cursor?.ceiling??null,cursor?.after??null]);
      const items:GenerationShotDossier['items']=[];for(const row of rows.rows.slice(0,GENERATION_SHOT_PAGE_SIZE)){
        const original=await this.shotSource(client,scope,row.generation_id);if(!jsonEqual(original.source.target,target)||original.source.shot.id!==anchor.source.shot.id)bad('shot dossier filtered source');
        const task=await this.readInTransaction(client,scope,row.generation_id),media=await reader.pageInTransaction(client,scope,row.generation_id);items.push({source:original.source,task,media});
      }
      const ceiling=cursor?.ceiling??items[0]?.task.job.generationId??null,last=items.at(-1),cursorBody=last&&ceiling?{scope,anchorGenerationId:query.anchorGenerationId,target,shotId:anchor.source.shot.id,ceiling,after:last.task.job.generationId}:null,next=rows.rows.length>GENERATION_SHOT_PAGE_SIZE&&cursorBody?generationCapture(GenerationShotCursorSchema,{...cursorBody,digest:generationDigest(cursorBody,GENERATION_SHOT_QUERY_BYTES)},GENERATION_SHOT_QUERY_BYTES):null;
      const clock=await client.query<{at:string}>(`SELECT to_char(transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at`),body={contractVersion:1,scope,anchor,queryDigest:generationDigest({scope,target,query},16384),ceiling,items,next,observedAt:clock.rows[0]?.at,formalAdoption:'not_read',meaning:'owned_shot_generation_attempt_page_only'};
      return generationCapture(GenerationShotDossierSchema,{...body,digest:generationDigest(body,GENERATION_SHOT_PAGE_BYTES)},GENERATION_SHOT_PAGE_BYTES-8192);
    });
  }
  private async readInTransaction(client:PoolClient,scope:GenerationScope,id:string){
    const job=await readGenerationJob(client,scope,id);if(!job)throw new GenerationError('NOT_FOUND','owned generation task snapshot');
    const prepared=await readGenerationPreparation(client,scope,job.preparationId);if(!prepared||prepared.requestDigest!==job.requestDigest)bad('original preparation');
    const {input:_input,meaning:_meaning,...receipt}=prepared,preparation=generationCapture(GenerationPreparationReceiptSchema,{...receipt,meaning:'generation_preparation_receipt_only'},GENERATION_PREPARATION_RECEIPT_BYTES);
    const progress=await readGenerationProgressInTransaction(client,job),archive=await this.media.snapshotInTransaction(client,scope,id),tasks=await client.query<TaskRow>(`SELECT tenant_id,task_id,workflow,version,input,max_attempts,status,attempts,fence,to_char(enqueue_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS enqueue_identity FROM camery_durable.tasks WHERE tenant_id=$1 AND task_id=$2`,[scope.tenantId,job.plannedTaskId]);
    if(tasks.rows.length>1)bad('duplicate durable task');const task=tasks.rows[0];if(task&&(task.tenant_id!==scope.tenantId||task.task_id!==job.plannedTaskId||task.workflow!==job.workflow.name||task.version!==job.workflow.version||task.max_attempts!==job.workflow.maxAttempts||!jsonEqual(task.input,generationTaskInput(job))))bad('durable identity');
    const worker=task?generationCapture(GenerationTaskWorkerSchema,{state:task.status,attempts:task.attempts,fence:task.fence},1024):null;
    let budget:unknown={state:'not_recorded'};let decodedAllocation:ReturnType<typeof decodeBudgetAllocation>|null=null,allocationDigest:string|null=null;
    if(job.budget){
      if(!task)bad('budget without original durable task');const projects=await client.query<ProjectRow>('SELECT * FROM camery_agents.budget_projects WHERE tenant_id=$1 AND project_id=$2',[scope.tenantId,scope.projectId]),allocations=await client.query<AllocationRow>('SELECT * FROM camery_agents.budget_allocations WHERE tenant_id=$1 AND project_id=$2 AND allocation_id=$3',[scope.tenantId,scope.projectId,job.budget.allocationId]);
      if(projects.rows.length!==1||allocations.rows.length!==1)bad('original project or allocation missing');const project=decodeBudgetProject(projects.rows[0]!),row=allocations.rows[0]!,allocation=decodeBudgetAllocation(row,project.currency);
      if(allocation.tenantId!==scope.tenantId||allocation.projectId!==scope.projectId||allocation.taskId!==job.plannedTaskId||allocation.allocationId!==job.budget.allocationId||!jsonEqual(allocation.agent,job.budget.agent)||allocation.taskFingerprint!==budgetTaskFingerprint(task!)||allocation.budget.currency!==job.budget.currency||String(allocation.budget.maxCostMicros)!==job.budget.reservedMicros||allocation.budget.maxSteps!==1||allocation.budget.maxTokens!==0)bad('actual original budget binding');
      if(allocation.confirmation&&digest({tenantId:scope.tenantId,projectId:scope.projectId,taskId:allocation.taskId,allocationId:allocation.allocationId,...allocation.confirmation})!==row.settlement_digest)bad('actual settlement evidence');
      decodedAllocation=allocation;allocationDigest=row.settlement_digest;
      budget={state:allocation.state,allocationId:allocation.allocationId,currency:allocation.budget.currency,reservedMicros:String(allocation.budget.maxCostMicros),actualMicros:allocation.confirmation?String(allocation.confirmation.actual.costMicros):null};
    }
    const resourceEvidence=await readGenerationResourceEvidence(client,job,prepared.command.connection,progress,decodedAllocation,allocationDigest);
    const archiveSummary={manifestDigest:archive.manifest?.digest??null,expected:archive.manifest?.files.length??null,archived:archive.candidates.length,matched:archive.candidates.filter(value=>value.specification==='matched').length,complete:archive.complete,retryAfter:archive.retryAfter,errorCode:archive.errorCode},recovery=this.recovery?await this.recovery.inspect(client,job,worker,progress,archiveSummary,!!job.budget&&(budget as {state:string}).state==='held',generationDigest(prepared.command.connection,196608)):null;
    const cancellation=await cancellationInstalled(client)?generationCancellationView(await readGenerationCancellation(client,job),progress):null,canCancel=!!cancellation&&!cancellation.record&&!!this.cancellations?.accepting()&&!!worker&&worker.state!=='cancelled'&&!(worker.state==='succeeded'&&!progress)&&!(progress&&['not_sent','rejected','remote_succeeded','remote_failed'].includes(progress.state));
    const clock=await client.query<{observed_at:string}>(`SELECT to_char(transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS observed_at`),body={contractVersion:1,scope,job,preparation,submitKey:prepared.input.source.command.submitKey,worker,progress,archive:{manifestDigest:archive.manifest?.digest??null,expected:archive.manifest?.files.length??null,archived:archive.candidates.length,matched:archive.candidates.filter(value=>value.specification==='matched').length,complete:archive.complete,retryAfter:archive.retryAfter,errorCode:archive.errorCode},budget,actions:{readSnapshot:true,readCandidates:true,cancel:canCancel,reconcile:recovery?.reconcile??false,resumeArchive:recovery?.resumeArchive??false},...(recovery?{recovery:recovery.recovery}:{}),...(cancellation?{cancellation}:{}),resourceEvidence,observedAt:clock.rows[0]?.observed_at,meaning:'generation_task_readonly_snapshot'};
    return generationCapture(GenerationTaskSnapshotSchema,{...body,digest:generationDigest(body,GENERATION_TASK_SNAPSHOT_BYTES)},GENERATION_TASK_SNAPSHOT_BYTES);
  }
  observe(scopeInput:GenerationScope,idInput:string,cursorInput?:GenerationTaskEventCursor){
    const scope=generationCapture(GenerationScopeSchema,scopeInput,4096),id=generationCapture(StableId,idInput,128),after=cursorInput?generationCapture(GenerationTaskEventCursorSchema,cursorInput,4096):null;
    if(after){const {digest,...body}=after;if(!jsonEqual(after.scope,scope)||after.generationId!==id||digest!==generationDigest(body,4096))throw new GenerationError('CONFLICT','original task event cursor scope or digest');}
    return this.snapshot(async client=>{
      const snapshot=await this.readInTransaction(client,scope,id),{job}=snapshot;if(after&&(after.operationId!==job.operationId||after.requestDigest!==job.requestDigest))throw new GenerationError('CONFLICT','original task event cursor operation');
      const rows=await client.query<{last_id:string}>('SELECT COALESCE(max(event_id),0)::text AS last_id FROM camery_durable.events WHERE tenant_id=$1 AND task_id=$2',[scope.tenantId,job.plannedTaskId]),last=rows.rows[0]?.last_id??'0',revision=snapshot.progress?.revision??'0';
      let reason:'connected'|'cursor_expired'|'cursor_ahead'|'history_gap'='connected',events:GenerationTaskEventHint[]=[];
      if(after&&Date.parse(after.expiresAt)<=Date.now())reason='cursor_expired';else if(after&&(BigInt(after.durableEventId)>BigInt(last)||BigInt(after.progressRevision)>BigInt(revision)))reason='cursor_ahead';else if(after){
        const next=await client.query<{event_id:string;action:string}>('SELECT event_id::text,action FROM camery_durable.events WHERE tenant_id=$1 AND task_id=$2 AND event_id>$3::bigint ORDER BY event_id LIMIT 33',[scope.tenantId,job.plannedTaskId,after.durableEventId]);
        if(next.rows.length>32)reason='history_gap';else events=next.rows.map(row=>{const known=GenerationTaskEventHintSchema.shape.action.safeParse(row.action);return generationCapture(GenerationTaskEventHintSchema,{source:'durable',id:row.event_id,action:known.success?known.data:'other'},1024);});
      }
      const body={contractVersion:1,scope,generationId:id,operationId:job.operationId,requestDigest:job.requestDigest,durableEventId:last,progressRevision:revision,stateDigest:generationDigest(generationTaskEventState(snapshot),GENERATION_TASK_SNAPSHOT_BYTES),expiresAt:new Date(Date.now()+GENERATION_TASK_EVENT_TTL_MS).toISOString()},cursor=generationCapture(GenerationTaskEventCursorSchema,{...body,digest:generationDigest(body,4096)},4096);
      return {snapshot,cursor,events,reason};
    });
  }
}
