import {z} from 'zod';
import {createHash} from 'node:crypto';
import {DurableWorker,DurableError,stepIdempotencyKey,type DurableStore,type Json,type PostgresDurableStore} from '@camery/durable';
import {AnchorCastingTaskReferenceSchema,ANCHOR_CASTING_WORKFLOW,ANCHOR_CASTING_WORKFLOW_VERSION,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {castingTaskId} from './casting-launch-record.js';
import {CastingConnectionBindingSchema,CastingSubmissionSchema,CastingTerminalSchema,CastingArchiveSchema,CastingImageProbeSchema,type CastingExecutionPorts} from './casting-execution.js';
import {createAnchorCastingWorkflow,loadCastingExecution,resolveCastingConnection,castingTerminal,CastingWorkflowLimitsSchema,type CastingWorkflowLimits} from './casting-workflow.js';

const Name=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),hash=(value:unknown)=>projectCommandDigest(value,1_048_576,'casting worker original identity');
function fail():never{throw new DurableError('CASTING_WORKER_BINDING','Casting worker requires its exact original task and ports');}
function bound<O,K extends keyof O>(owner:O,key:K):O[K]{const value=owner[key];if(typeof value!=='function')fail();return value.bind(owner) as O[K];}
/** Capture method identities once; replacing a host callback during a suspended attempt must not retarget it. */
function capturePorts(input:CastingExecutionPorts):CastingExecutionPorts{
  return Object.freeze({
    source:Object.freeze({load:bound(input.source,'load'),isCurrent:bound(input.source,'isCurrent'),...(input.source.assertResumeInTransaction?{assertResumeInTransaction:bound(input.source,'assertResumeInTransaction')}:{})}),
    connections:Object.freeze({resolve:bound(input.connections,'resolve')}),
    permits:Object.freeze({acquire:bound(input.permits,'acquire'),assertActive:bound(input.permits,'assertActive'),release:bound(input.permits,'release')}),
    references:Object.freeze({stage:bound(input.references,'stage'),assertAvailable:bound(input.references,'assertAvailable')}),
    media:Object.freeze({probe:bound(input.media,'probe'),archive:bound(input.media,'archive'),read:bound(input.media,'read')})
  });
}
/** Exact dispatch only. Construction registers the handler but neither claims work nor calls the provider. */
export function createAnchorCastingWorker(options:{journal:DurableStore&Partial<Pick<PostgresDurableStore,'resumeRecordedTask'>>;ports:CastingExecutionPorts;limits:CastingWorkflowLimits}){
  const journal=options.journal,ports=capturePorts(options.ports),limits=captureProjectCommand(CastingWorkflowLimitsSchema,options.limits,'casting worker limits',4096);
  const runTimeoutMs=Math.min(86_400_000,8*(limits.monitorTimeoutMs+limits.archiveTimeoutMs+120_000)+2*limits.transferTimeoutMs+120_000);
  const worker=new DurableWorker(journal,{leaseMs:30_000,runTimeoutMs,retryDelayMs:1000,maxSteps:128});worker.register(createAnchorCastingWorkflow(ports,limits));
  const capture=(input:unknown)=>captureProjectCommand(AnchorCastingTaskReferenceSchema,input,'casting worker reference',8192);
  async function original(reference:AnchorCastingTaskReference){
    const key={tenantId:reference.tenantId,taskId:castingTaskId(reference)},task=await journal.get(key);if(!task||task.tenantId!==key.tenantId||task.taskId!==key.taskId||task.workflow!==ANCHOR_CASTING_WORKFLOW||task.version!==ANCHOR_CASTING_WORKFLOW_VERSION||task.maxAttempts!==1||hash(task.input)!==hash(reference))fail();return {key,task};
  }
  async function reconcileKnownMonitor(input:unknown,actorInput:string){
    const reference=capture(input),actorId=captureProjectCommand(Name,actorInput,'casting reconciliation actor',1024),{key,task}=await original(reference);
    if(task.status!=='reconciling')return {state:'not_reconciling' as const};
    const steps=await journal.steps(key);if(steps.length>128)fail();const unknown=steps.filter(step=>step.kind==='external'&&step.status==='unknown');
    if(unknown.length!==1)return {state:'manual_required' as const};const step=unknown[0]!,match=/^casting\.candidate\.([0-7])\.monitor$(?![\s\S])/.exec(step.key);
    if(!match)return {state:'manual_required' as const};
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
    try{
    const index=Number(match[1]),{record}=await loadCastingExecution(ports,reference,controller.signal),candidate=record.execution.candidates[index];if(!candidate)fail();
    const submissionStep=steps.find(value=>value.key===`casting.candidate.${index}.submit`&&value.kind==='external'&&value.status==='completed'),connectionStep=steps.find(value=>value.key==='casting.connection'&&value.kind==='replayable'&&value.status==='completed');if(!submissionStep||!connectionStep)fail();
    const submission=captureProjectCommand(CastingSubmissionSchema,submissionStep.output,'casting original submitted prompt',4096),binding=captureProjectCommand(CastingConnectionBindingSchema,connectionStep.output,'casting original physical binding',8192);
    if(submission.state!=='submitted'||submission.candidateId!==candidate.id||submission.requestDigest!==candidate.requestDigest||submission.callKey!==candidate.callKey||submission.bindingDigest!==binding.digest||submission.stepKey!==stepIdempotencyKey(key,submissionStep.key)||step.idempotencyKey!==stepIdempotencyKey(key,step.key)||hash(step.input)!==hash({submission,bindingDigest:binding.digest}))fail();
    const {digest,...body}=binding;if(hash(body)!==digest)fail();
      const resolved=await resolveCastingConnection(ports,reference,record,controller.signal);if(hash(resolved.binding)!==hash(binding))fail();
      // Known prompt IDs permit an authoritative read, never a new submission or a client-supplied success signal.
      const terminal=castingTerminal(await resolved.connector.poll(submission.promptId,{tenantId:reference.tenantId,connectionId:binding.connectionId,modeDigest:binding.mode.digest,idempotencyKey:candidate.callKey,signal:controller.signal}),submission);
      if(!terminal)return {state:'remote_not_terminal' as const,promptId:submission.promptId};
      await journal.reconcile({...key,stepKey:step.key,actorId,resolution:{kind:'completed',output:JSON.parse(JSON.stringify(terminal)) as Json}});
      return {state:'reconciled' as const,promptId:submission.promptId};
    }finally{clearTimeout(timer);}
  }
  async function reconcileKnownArchive(input:unknown,actorInput:string){
    const reference=capture(input),actorId=captureProjectCommand(Name,actorInput,'casting archive reconciliation actor',1024),{key,task}=await original(reference);
    if(task.status!=='reconciling')return {state:'not_reconciling' as const};
    const steps=await journal.steps(key);if(steps.length>128)fail();const unknown=steps.filter(step=>step.kind==='external'&&step.status==='unknown');
    if(unknown.length!==1)return {state:'manual_required' as const};const step=unknown[0]!,match=/^casting\.candidate\.([0-7])\.archive$(?![\s\S])/.exec(step.key);if(!match)return {state:'manual_required' as const};
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
    try{
      const index=Number(match[1]),{record}=await loadCastingExecution(ports,reference,controller.signal),candidate=record.execution.candidates[index];if(!candidate)fail();
      const connection=steps.find(value=>value.key==='casting.connection'&&value.kind==='replayable'&&value.status==='completed'),submit=steps.find(value=>value.key===`casting.candidate.${index}.submit`&&value.kind==='external'&&value.status==='completed'),monitor=steps.find(value=>value.key===`casting.candidate.${index}.monitor`&&value.kind==='external'&&value.status==='completed');if(!connection||!submit||!monitor)fail();
      const binding=captureProjectCommand(CastingConnectionBindingSchema,connection.output,'casting archived original connection',8192),{digest:bindingDigest,...bindingBody}=binding,submission=captureProjectCommand(CastingSubmissionSchema,submit.output,'casting archived original prompt',4096),terminal=captureProjectCommand(CastingTerminalSchema,monitor.output,'casting archived terminal',8192),{digest:terminalDigest,...terminalBody}=terminal;
      if(hash(bindingBody)!==bindingDigest||binding.tenantId!==reference.tenantId||binding.projectKey!==reference.projectKey||binding.connectionId!==record.preparation.profile.connectionId||binding.profileDigest!==record.execution.profileDigest||hash(binding.mode)!==hash(record.preparation.profile.mode)||hash(terminalBody)!==terminalDigest||terminal.state!=='remote_succeeded'||terminal.file===null||terminal.candidateId!==candidate.id||terminal.bindingDigest!==binding.digest||submission.state!=='submitted'||submission.candidateId!==candidate.id||submission.requestDigest!==candidate.requestDigest||submission.callKey!==candidate.callKey||submission.bindingDigest!==binding.digest||submission.promptId!==terminal.promptId||submission.stepKey!==stepIdempotencyKey(key,submit.key)||submit.idempotencyKey!==submission.stepKey||monitor.idempotencyKey!==stepIdempotencyKey(key,monitor.key)||hash(monitor.input)!==hash({submission,bindingDigest:binding.digest})||step.idempotencyKey!==stepIdempotencyKey(key,step.key)||hash(step.input)!==hash({reference,candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,terminalDigest:terminal.digest}))fail();
      // Read only already-persisted original bytes. Absence or corruption never causes a new download, archive or /prompt call.
      const actual=await ports.media.read({reference,taskId:key.taskId,candidateId:candidate.id},controller.signal);
      if(!(actual.bytes instanceof Uint8Array)||actual.bytes.byteLength===0||actual.bytes.byteLength>67_108_864)fail();const bytes=new Uint8Array(actual.bytes),receipt=captureProjectCommand(CastingArchiveSchema,actual.receipt,'casting persisted original archive',16_384),{digest,...body}=receipt;
      if(hash(body)!==digest||hash(receipt.reference)!==hash(reference)||receipt.taskId!==key.taskId||receipt.candidateId!==candidate.id||receipt.requestDigest!==candidate.requestDigest||receipt.bindingDigest!==binding.digest||receipt.promptId!==terminal.promptId||hash(receipt.remoteFile)!==hash(terminal.file)||receipt.media.bytes!==bytes.byteLength||receipt.media.sha256!==createHash('sha256').update(bytes).digest('hex'))fail();
      const image=captureProjectCommand(CastingImageProbeSchema,await ports.media.probe(bytes,controller.signal),'casting persisted decoded image',1024),specification=image.width===record.preparation.resolution.width&&image.height===record.preparation.resolution.height?'matched':'mismatch';
      if(hash(image)!==hash(receipt.media.image)||receipt.specification!==specification)fail();controller.signal.throwIfAborted();
      await journal.reconcile({...key,stepKey:step.key,actorId,resolution:{kind:'completed',output:JSON.parse(JSON.stringify(receipt)) as Json}});
      return {state:'reconciled' as const,candidateId:candidate.id,archiveDigest:receipt.digest};
    }finally{clearTimeout(timer);}
  }
  async function resumeKnownTail(input:unknown,actorInput:string){
    const reference=capture(input),actorId=captureProjectCommand(Name,actorInput,'casting original replay actor',1024),{key,task}=await original(reference);
    if(typeof journal.resumeRecordedTask!=='function'||typeof ports.source.assertResumeInTransaction!=='function')return {state:'replay_unavailable' as const};
    if(task.status!=='failed')return {state:'not_failed' as const};
    const steps=await journal.steps(key);if(steps.length>128)fail();if(steps.some(step=>step.kind==='external'&&(step.status==='running'||step.status==='unknown')))return {state:'manual_required' as const};
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60_000);
    try{
      const {record}=await loadCastingExecution(ports,reference,controller.signal),connection=steps.find(step=>step.key==='casting.connection'&&step.status==='completed'&&step.kind==='replayable');if(!connection)fail();
      const binding=captureProjectCommand(CastingConnectionBindingSchema,connection.output,'casting paid tail connection',8192),{digest,...bindingBody}=binding;
      if(hash(bindingBody)!==digest||binding.tenantId!==reference.tenantId||binding.projectKey!==reference.projectKey||binding.connectionId!==record.preparation.profile.connectionId||binding.profileDigest!==record.execution.profileDigest||hash(binding.mode)!==hash(record.preparation.profile.mode))fail();
      const known=steps.filter(step=>step.kind==='external'&&step.status==='completed'&&/^casting\.candidate\.[0-7]\.submit$(?![\s\S])/.test(step.key)).filter(step=>{
        const parsed=CastingSubmissionSchema.safeParse(step.output);if(!parsed.success)fail();return parsed.data.state==='submitted';
      }).at(-1);
      if(!known)return {state:'manual_required' as const};
      const submission=captureProjectCommand(CastingSubmissionSchema,known.output,'casting original paid tail prompt',4096);if(submission.state!=='submitted')fail();
      const index=Number(known.key.split('.')[2]),candidate=record.execution.candidates[index];
      if(!candidate||submission.candidateId!==candidate.id||submission.requestDigest!==candidate.requestDigest||submission.callKey!==candidate.callKey||submission.bindingDigest!==binding.digest||submission.stepKey!==stepIdempotencyKey(key,known.key))fail();
      const result=await journal.resumeRecordedTask({...key,actorId,workflow:ANCHOR_CASTING_WORKFLOW,version:ANCHOR_CASTING_WORKFLOW_VERSION,inputFingerprint:hash(reference),expectedFence:task.fence,reason:'CASTING_KNOWN_PAID_TAIL_REPLAY',completedExternal:{key:known.key,fingerprint:known.fingerprint,outputFingerprint:hash(known.output)}},client=>ports.source.assertResumeInTransaction!(client,reference,controller.signal));
      return {state:result.replayed?'original_replay_recorded' as const:'queued_for_original_replay' as const,promptId:submission.promptId};
    }finally{clearTimeout(timer);}
  }
  return Object.freeze({reconcileKnownMonitor,reconcileKnownArchive,resumeKnownTail,async runOriginal(input:unknown,workerInput:string){
    const reference=capture(input),workerId=captureProjectCommand(Name,workerInput,'casting worker identity',1024),{key,task}=await original(reference);
    if(task.status==='reconciling'){const recovery=await reconcileKnownMonitor(reference,workerId);if(recovery.state==='manual_required')await reconcileKnownArchive(reference,workerId);}
    return worker.runTask(key,workerId);
  }});
}
