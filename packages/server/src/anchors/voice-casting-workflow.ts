import {z} from 'zod';
import {ComfyUiConnector,ModeDefinition,ModelError,type CallContext,type JsonObject} from '@camery/model-modes';
import {DurableError,stepIdempotencyKey,type Json,type Workflow} from '@camery/durable';
import {VoiceCastingTaskReferenceSchema,VOICE_CASTING_WORKFLOW,VOICE_CASTING_WORKFLOW_VERSION,type VoiceCastingTaskReference} from '@camery/ir/voice-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {captureVoiceCastingRecord,type VoiceCastingRecord} from './voice-casting-record.js';
import {captureVoiceCastingLaunch,voiceCastingTaskId,originalVoiceCastingLaunch,voiceCastingLaunchBudget} from './voice-casting-launch-record.js';
import {VOICE_CASTING_PROFILE_BYTES} from './voice-casting-contracts.js';
import {estimateVoiceCastingCost} from './voice-casting-cost.js';
import {voiceCastingTerminal,VoiceCastingTerminalSchema,type VoiceCastingTerminal} from './voice-casting-output.js';
import {probeVoiceCastingWav,voiceCastingAudioSpecification,VOICE_CASTING_AUDIO_BYTES,type VoiceCastingAudioProbe} from './voice-casting-audio.js';
import {CastingWorkflowLimitsSchema,type CastingWorkflowLimits} from './casting-workflow.js';
import {VoiceCastingExecutionFrameSchema,VOICE_CASTING_FRAME_BYTES,VoiceCastingConnectionBindingSchema,VoiceCastingPermitSchema,VoiceCastingPermitReleaseSchema,VoiceCastingReferenceTransferSchema,VoiceCastingSubmissionSchema,VoiceCastingArchiveSchema,voiceCastingExecutionKey,captureVoiceCastingExecutionPorts,type VoiceCastingExecutionPorts,type VoiceCastingConnectionBinding,type VoiceCastingPermit,type VoiceCastingReleaseEvidence,type VoiceCastingArchive,type VoiceCastingReferenceTransfer} from './voice-casting-execution.js';

export {CastingWorkflowLimitsSchema as VoiceCastingWorkflowLimitsSchema};
export type VoiceCastingWorkflowLimits=CastingWorkflowLimits;
const hash=(value:unknown)=>projectCommandDigest(value,1_048_576,'voice execution checkpoint');
const equal=(a:unknown,b:unknown)=>hash(a)===hash(b);
const encoded=(value:unknown):Json=>JSON.parse(JSON.stringify(value)) as Json;
function fail(code:string):never{throw new DurableError(code,'Voice casting cannot proceed with this original execution binding');}
function capture<S extends z.ZodType>(schema:S,input:unknown,bytes=1_048_576):z.infer<S>{return captureProjectCommand(schema,input,'voice execution boundary',bytes);}
function checked<S extends z.ZodType<{digest:string}>>(schema:S,input:unknown):z.infer<S>{const value=capture(schema,input),{digest,...body}=value;if(hash(body)!==digest)fail('VOICE_CHECKPOINT_DIGEST');return value;}
export async function loadVoiceCastingExecution(ports:VoiceCastingExecutionPorts,reference:VoiceCastingTaskReference,signal:AbortSignal){
  const frame=capture(VoiceCastingExecutionFrameSchema,await ports.source.load(reference,signal),VOICE_CASTING_FRAME_BYTES),key=voiceCastingExecutionKey(reference),record=captureVoiceCastingRecord(frame.record,key),launch=captureVoiceCastingLaunch(frame.launch,key);
  originalVoiceCastingLaunch(launch.receipt,record);
  if(!equal(launch.receipt.reference,reference)||!equal(frame.allocation,launch.allocation)||frame.allocation.state!=='held'||!equal(voiceCastingLaunchBudget(record,launch.receipt.sourceCheckedAt),frame.allocation.budget))fail('VOICE_ORIGINAL_ALLOCATION');return {record,launch};
}
export async function resolveVoiceCastingConnection(ports:VoiceCastingExecutionPorts,reference:VoiceCastingTaskReference,record:VoiceCastingRecord,signal:AbortSignal){
  const resolved=await ports.connections.resolve(reference,record,signal),binding=checked(VoiceCastingConnectionBindingSchema,resolved.binding),mode=capture(ModeDefinition,resolved.mode,VOICE_CASTING_PROFILE_BYTES),p=record.preparation,concurrency=mode.capabilities.maxConcurrency;
  if(binding.tenantId!==reference.tenantId||binding.projectKey!==reference.projectKey||binding.connectionId!==p.profile.connectionId||binding.profileDigest!==record.execution.profileDigest||!equal(binding.mode,p.profile.mode)||hash(mode)!==p.profile.mode.digest||mode.kind!=='tts'||mode.connector.kind!=='comfyui'||mode.connector.profile!==record.execution.profile.connectorProfile||concurrency.value===null||concurrency.verification==='unverified'||binding.maximumConcurrentJobs>concurrency.value||!equal(estimateVoiceCastingCost(mode,p.candidates.length),p.cost))fail('VOICE_PHYSICAL_CONNECTION_BINDING');
  if(typeof resolved.transport?.exchange!=='function')fail('VOICE_TRANSPORT_UNAVAILABLE');const exchange=resolved.transport.exchange.bind(resolved.transport);
  return {binding,connector:new ComfyUiConnector({exchange},{workflow:record.execution.profile.workflow as JsonObject,mappings:record.execution.profile.mappings})};
}
function call(reference:VoiceCastingTaskReference,binding:VoiceCastingConnectionBinding,signal:AbortSignal,idempotencyKey:string):CallContext{return {tenantId:reference.tenantId,connectionId:binding.connectionId,modeDigest:binding.mode.digest,idempotencyKey,signal};}
async function delay(ms:number,signal:AbortSignal){signal.throwIfAborted();await new Promise<void>((resolve,reject)=>{const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);reject(new DurableError('VOICE_MONITOR_ABORTED','Voice history observation interrupted'));},timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);signal.addEventListener('abort',stop,{once:true});if(signal.aborted)stop();});}
async function release(ports:VoiceCastingExecutionPorts,permit:VoiceCastingPermit,evidence:VoiceCastingReleaseEvidence,signal:AbortSignal){
  const value=checked(VoiceCastingPermitReleaseSchema,await ports.permits.release(permit,evidence,signal));if(value.id!==permit.id||value.taskId!==permit.taskId||value.candidateId!==permit.candidateId||value.bindingDigest!==permit.bindingDigest||value.evidenceDigest!==hash(evidence)||value.reason!==(evidence.state==='not_submitted'?'not_submitted':'terminal'))fail('VOICE_PERMIT_RELEASE');return value;
}
export function captureVoiceCastingArchive(input:unknown,expected:{reference:VoiceCastingTaskReference;taskId:string;record:VoiceCastingRecord;index:number;binding:VoiceCastingConnectionBinding;terminal:VoiceCastingTerminal;audio:VoiceCastingAudioProbe}):VoiceCastingArchive{
  const value=checked(VoiceCastingArchiveSchema,input),candidate=expected.record.execution.candidates[expected.index];if(!candidate)fail('VOICE_CANDIDATE_INDEX');const measured=voiceCastingAudioSpecification(expected.audio,expected.record.preparation.audio);
  if(!equal(value.reference,expected.reference)||value.taskId!==expected.taskId||value.candidateId!==candidate.id||value.requestDigest!==candidate.requestDigest||value.bindingDigest!==expected.binding.digest||value.promptId!==expected.terminal.promptId||value.outputNodeId!==expected.terminal.outputNodeId||!equal(value.remoteFile,expected.terminal.file)||value.media.sha256!==expected.audio.sha256||value.media.bytes!==expected.audio.bytes||!equal(value.media.audio,expected.audio)||value.specification!==measured.specification||!equal(value.reasons,measured.reasons))fail('VOICE_ARCHIVE_BINDING');return value;
}

/** Original submission, authoritative terminal and verified byte archive remain separate journal effects. */
export function createVoiceCastingWorkflow(inputPorts:VoiceCastingExecutionPorts,inputLimits:VoiceCastingWorkflowLimits):Workflow{
  const ports=captureVoiceCastingExecutionPorts(inputPorts),limits=capture(CastingWorkflowLimitsSchema,inputLimits,4096);
  return {name:VOICE_CASTING_WORKFLOW,version:VOICE_CASTING_WORKFLOW_VERSION,async run(raw,context){
    const reference=capture(VoiceCastingTaskReferenceSchema,raw,8192),taskId=voiceCastingTaskId(reference),key={tenantId:reference.tenantId,taskId};if(context.task.tenantId!==reference.tenantId||context.task.taskId!==taskId)fail('VOICE_TASK_REFERENCE');
    const {record}=await loadVoiceCastingExecution(ports,reference,context.signal),resolved=await resolveVoiceCastingConnection(ports,reference,record,context.signal),{binding,connector}=resolved;
    const originalBinding=checked(VoiceCastingConnectionBindingSchema,await context.step('voice.connection',{kind:'replayable',input:encoded({reference,profileDigest:record.execution.profileDigest})},async()=>encoded(binding)));if(!equal(originalBinding,binding))fail('VOICE_CONNECTION_CHANGED');
    const transfers:VoiceCastingReferenceTransfer[]=[];
    for(const [index,asset] of record.preparation.references.entries()){
      const value=checked(VoiceCastingReferenceTransferSchema,await context.step(`voice.reference.${index}`,{kind:'replayable',input:encoded({reference,bindingDigest:binding.digest,asset}),timeoutMs:limits.transferTimeoutMs},async effect=>{
        if(await ports.source.isCurrent(reference,record,effect.signal)!==true)fail('VOICE_SOURCE_CHANGED_BEFORE_TRANSFER');return encoded(await ports.references.stage({reference,taskId,binding,asset},effect.signal));
      }));
      if(value.taskId!==taskId||value.bindingDigest!==binding.digest||!equal(value.asset,asset.asset)||value.role!==asset.role||value.rank!==asset.rank||value.slot!==asset.slot||value.plannedInputName!==asset.plannedInputName||value.sha256!==asset.asset.sha256)fail('VOICE_REFERENCE_TRANSFER');transfers.push(value);
    }
    const outcomes:Array<{state:string;specification:string|null}>=[];let stopReason:string|null=null;
    for(const [index,candidate] of record.execution.candidates.entries()){
      const base={reference,candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest};
      const permit=checked(VoiceCastingPermitSchema,await context.step(`voice.candidate.${index}.permit`,{kind:'replayable',input:encoded(base)},async effect=>encoded(await ports.permits.acquire({binding,taskId,candidateId:candidate.id},effect.signal))));
      if(permit.taskId!==taskId||permit.candidateId!==candidate.id||permit.bindingDigest!==binding.digest)fail('VOICE_PERMIT_BINDING');
      const priorStopReason=stopReason,submitKey=`voice.candidate.${index}.submit`;
      const submission=capture(VoiceCastingSubmissionSchema,await context.step(submitKey,{kind:'external',input:encoded({...base,callKey:candidate.callKey,compiledWorkflowDigest:candidate.compiledWorkflowDigest,transfers:transfers.map(value=>value.digest),priorStopReason})},async effect=>{
        if(priorStopReason!==null)return encoded({state:'not_submitted',candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,reason:priorStopReason});
        if(await ports.source.isCurrent(reference,record,effect.signal)!==true)return encoded({state:'not_submitted',candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,reason:'SOURCE_OR_EXECUTION_POLICY_CHANGED'});
        await ports.permits.assertActive(permit,binding,effect.signal);for(const transfer of transfers)await ports.references.assertAvailable(transfer,binding,effect.signal);
        try{const job=await connector.submit(candidate.parameters as JsonObject,call(reference,binding,effect.signal,candidate.callKey));return encoded({state:'submitted',candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,promptId:job.id,callKey:candidate.callKey,stepKey:effect.idempotencyKey});}
        catch(problem){if(problem instanceof ModelError&&(problem.outcome==='not_sent'||problem.outcome==='rejected'))return encoded({state:'not_submitted',candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,reason:problem.outcome==='not_sent'?'CONNECTOR_NOT_SENT':'CONNECTOR_REJECTED'});throw problem;}
      }));
      if(submission.candidateId!==candidate.id||submission.requestDigest!==candidate.requestDigest||submission.bindingDigest!==binding.digest||submission.state==='submitted'&&(submission.callKey!==candidate.callKey||submission.stepKey!==stepIdempotencyKey(key,submitKey)))fail('VOICE_SUBMISSION_BINDING');
      if(submission.state==='not_submitted'){await context.step(`voice.candidate.${index}.release`,{kind:'replayable',input:encoded({permit,submission})},async effect=>encoded(await release(ports,permit,submission,effect.signal)));stopReason='PRIOR_NOT_SUBMITTED';outcomes.push({state:'not_submitted',specification:null});continue;}
      const terminal=checked(VoiceCastingTerminalSchema,await context.step(`voice.candidate.${index}.monitor`,{kind:'external',input:encoded({submission,bindingDigest:binding.digest}),timeoutMs:limits.monitorTimeoutMs},async effect=>{
        const deadline=Date.now()+limits.monitorTimeoutMs;
        while(Date.now()<deadline){const value=voiceCastingTerminal(await connector.poll(submission.promptId,call(reference,binding,effect.signal,candidate.callKey)),{candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,promptId:submission.promptId,outputNodeId:record.preparation.profile.outputNodeId});if(value)return encoded(value);await delay(Math.min(limits.pollIntervalMs,Math.max(1,deadline-Date.now())),effect.signal);}return fail('VOICE_MONITOR_INCOMPLETE');
      }));
      if(terminal.candidateId!==candidate.id||terminal.requestDigest!==candidate.requestDigest||terminal.promptId!==submission.promptId||terminal.bindingDigest!==binding.digest||terminal.outputNodeId!==record.preparation.profile.outputNodeId)fail('VOICE_TERMINAL_BINDING');
      await context.step(`voice.candidate.${index}.release`,{kind:'replayable',input:encoded({permit,terminal})},async effect=>encoded(await release(ports,permit,terminal,effect.signal)));
      if(terminal.state!=='remote_succeeded'||terminal.file===null){if(terminal.state==='rejected_output')stopReason='PRIOR_OUTPUT_CONTRACT_MISMATCH';outcomes.push({state:terminal.state,specification:null});continue;}
      const stored=checked(VoiceCastingArchiveSchema,await context.step(`voice.candidate.${index}.archive`,{kind:'external',input:encoded({...base,terminalDigest:terminal.digest}),timeoutMs:limits.archiveTimeoutMs},async effect=>{
        const downloaded=await connector.download(terminal.file!,call(reference,binding,effect.signal,candidate.callKey));if(!(downloaded.bytes instanceof Uint8Array)||downloaded.bytes.byteLength>VOICE_CASTING_AUDIO_BYTES)fail('VOICE_MEDIA_LIMIT');const bytes=new Uint8Array(downloaded.bytes),audio=probeVoiceCastingWav(bytes),measured=voiceCastingAudioSpecification(audio,record.preparation.audio),expected={reference,taskId,record,index,binding,terminal,audio};
        const ack=captureVoiceCastingArchive(await ports.media.archive({reference,taskId,candidateId:candidate.id,requestDigest:candidate.requestDigest,binding,terminal,audio,bytes:new Uint8Array(bytes),specification:measured.specification,reasons:[...measured.reasons]},effect.signal),expected);
        const readback=await ports.media.read({reference,taskId,candidateId:candidate.id},effect.signal);if(!(readback.bytes instanceof Uint8Array)||readback.bytes.byteLength!==bytes.byteLength||readback.bytes.byteLength>VOICE_CASTING_AUDIO_BYTES)fail('VOICE_ARCHIVE_BYTES');const actualAudio=probeVoiceCastingWav(new Uint8Array(readback.bytes)),actual=captureVoiceCastingArchive(readback.receipt,expected);if(!equal(actualAudio,audio)||!equal(actual,ack))fail('VOICE_ARCHIVE_READBACK');return encoded(actual);
      }));
      captureVoiceCastingArchive(stored,{reference,taskId,record,index,binding,terminal,audio:stored.media.audio});if(stored.specification==='mismatch')stopReason='PRIOR_OUTPUT_SPECIFICATION_MISMATCH';outcomes.push({state:'archived',specification:stored.specification});
    }
    return encoded({state:outcomes.every(value=>value.state==='archived'&&value.specification==='matched')?'archived':'blocked',preparationId:reference.preparationId,recordDigest:reference.recordDigest,candidateIds:record.execution.candidates.map(value=>value.id)});
  }};
}
