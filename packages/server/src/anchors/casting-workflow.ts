import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ComfyUiConnector,ModeDefinition,ModelError,type CallContext,type JsonObject,type RemoteJob} from '@camery/model-modes';
import {DurableError,type Json,type Workflow} from '@camery/durable';
import {AnchorCastingTaskReferenceSchema,ANCHOR_CASTING_WORKFLOW,ANCHOR_CASTING_WORKFLOW_VERSION,type AnchorCastingTaskReference} from '@camery/ir/anchor-casting-launch';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {captureCastingRecord,type CastingRecord} from './casting-record.js';
import {captureCastingLaunch,castingTaskId,originalCastingLaunch,castingLaunchBudget} from './casting-launch-record.js';
import {estimateAnchorCastingCost} from './casting-cost.js';
import {CastingExecutionFrameSchema,CastingConnectionBindingSchema,CastingPermitSchema,CastingPermitReleaseSchema,CastingReferenceTransferSchema,CastingSubmissionSchema,CastingTerminalSchema,CastingArchiveSchema,CastingImageProbeSchema,type CastingExecutionPorts,type CastingConnectionBinding,type CastingSubmission,type CastingTerminal,type CastingArchive,type CastingPermit,type CastingReleaseEvidence} from './casting-execution.js';

const FRAME_BYTES=21_110_784,JSON_BYTES=1_048_576,MEDIA_BYTES=67_108_864;
export const CastingWorkflowLimitsSchema=z.strictObject({monitorTimeoutMs:z.int().min(1000).max(900_000),pollIntervalMs:z.int().min(100).max(60_000),archiveTimeoutMs:z.int().min(1000).max(300_000),transferTimeoutMs:z.int().min(1000).max(300_000)}).refine(value=>value.pollIntervalMs<value.monitorTimeoutMs);
const Limits=CastingWorkflowLimitsSchema;
export type CastingWorkflowLimits=z.infer<typeof Limits>;
const hash=(value:unknown)=>projectCommandDigest(value,JSON_BYTES,'casting execution checkpoint');
const equal=(a:unknown,b:unknown)=>hash(a)===hash(b);
const encoded=(value:unknown):Json=>JSON.parse(JSON.stringify(value)) as Json;
function fail(code:string):never{throw new DurableError(code,'Casting execution cannot proceed with this original binding');}
function captured<S extends z.ZodType>(schema:S,input:unknown,bytes=JSON_BYTES):z.infer<S>{return captureProjectCommand(schema,input,'casting execution record',bytes);}
function fingerprinted<S extends z.ZodType<{digest:string}>>(schema:S,input:unknown):z.infer<S>{const value=captured(schema,input),{digest,...body}=value;if(hash(body)!==digest)fail('CASTING_CHECKPOINT_DIGEST');return value;}
export function castingReferenceKey(reference:AnchorCastingTaskReference){return {tenantId:reference.tenantId,projectKey:reference.projectKey,preparationId:reference.preparationId,subjectId:reference.subjectId,authorId:reference.authorId,target:{tenantId:reference.nativeTenantId,projectId:reference.nativeProjectId}};}
export async function loadCastingExecution(ports:CastingExecutionPorts,reference:AnchorCastingTaskReference,signal:AbortSignal){
  const frame=captured(CastingExecutionFrameSchema,await ports.source.load(reference,signal),FRAME_BYTES),key=castingReferenceKey(reference),record=captureCastingRecord(frame.record,key),launch=captureCastingLaunch(frame.launch,key);
  originalCastingLaunch(launch.receipt,record);
  if(!equal(launch.receipt.reference,reference)||!equal(frame.allocation,launch.allocation)||frame.allocation.state!=='held'||!equal(castingLaunchBudget(record),frame.allocation.budget))fail('CASTING_ORIGINAL_ALLOCATION');
  return {record,launch};
}
export async function resolveCastingConnection(ports:CastingExecutionPorts,reference:AnchorCastingTaskReference,record:CastingRecord,signal:AbortSignal){
  const resolved=await ports.connections.resolve(reference,record,signal),binding=fingerprinted(CastingConnectionBindingSchema,resolved.binding),mode=captured(ModeDefinition,resolved.mode),p=record.preparation,concurrency=mode.capabilities.maxConcurrency;
  if(binding.tenantId!==reference.tenantId||binding.projectKey!==reference.projectKey||binding.connectionId!==p.profile.connectionId||binding.profileDigest!==record.execution.profileDigest||!equal(binding.mode,p.profile.mode)||hash(mode)!==p.profile.mode.digest||mode.kind!=='image'||mode.connector.kind!=='comfyui'||mode.connector.profile!==record.execution.profile.connectorProfile||concurrency.value===null||concurrency.verification==='unverified'||binding.maximumConcurrentJobs>concurrency.value||!equal(estimateAnchorCastingCost(mode,p.candidates.length),p.cost))fail('CASTING_PHYSICAL_CONNECTION_BINDING');
  if(typeof resolved.transport?.exchange!=='function')fail('CASTING_TRANSPORT_UNAVAILABLE');
  const exchange=resolved.transport.exchange.bind(resolved.transport),connector=new ComfyUiConnector({exchange},{workflow:record.execution.profile.workflow as JsonObject,mappings:record.execution.profile.mappings});
  return {binding,connector};
}
function call(reference:AnchorCastingTaskReference,binding:CastingConnectionBinding,signal:AbortSignal,idempotencyKey:string):CallContext{return {tenantId:reference.tenantId,connectionId:binding.connectionId,modeDigest:binding.mode.digest,idempotencyKey,signal};}
export function castingTerminal(job:RemoteJob,submission:Extract<CastingSubmission,{state:'submitted'}>):CastingTerminal|null{
  if(job.id!==submission.promptId)fail('CASTING_PROMPT_ID');
  let body:Omit<CastingTerminal,'digest'>;
  if(job.state==='failed')body={candidateId:submission.candidateId,promptId:job.id,bindingDigest:submission.bindingDigest,state:'remote_failed',file:null,observedFiles:null,reason:'REMOTE_EXECUTION_FAILED'};
  else if(job.state==='remote_succeeded'){
    const files=job.result&&typeof job.result==='object'&&!Array.isArray(job.result)?job.result['files']:null;
    if(!Array.isArray(files))fail('CASTING_TERMINAL_FILES');
    if(files.length!==1)body={candidateId:submission.candidateId,promptId:job.id,bindingDigest:submission.bindingDigest,state:'rejected_output',file:null,observedFiles:files.length,reason:'OUTPUT_COUNT_MISMATCH'};
    else body={candidateId:submission.candidateId,promptId:job.id,bindingDigest:submission.bindingDigest,state:'remote_succeeded',file:captured(CastingTerminalSchema.shape.file.unwrap(),files[0]),observedFiles:1,reason:null};
  }else return null;
  return fingerprinted(CastingTerminalSchema,{...body,digest:hash(body)});
}
async function delay(ms:number,signal:AbortSignal):Promise<void>{
  signal.throwIfAborted();await new Promise<void>((resolve,reject)=>{const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);reject(new DurableError('CASTING_MONITOR_ABORTED','Casting monitor interrupted'));},timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);signal.addEventListener('abort',stop,{once:true});if(signal.aborted)stop();});
}
function candidateIdentity(record:CastingRecord,index:number){const candidate=record.execution.candidates[index];if(!candidate)fail('CASTING_CANDIDATE_INDEX');return candidate;}
async function releasePermit(ports:CastingExecutionPorts,permit:CastingPermit,evidence:CastingReleaseEvidence,signal:AbortSignal){
  const value=fingerprinted(CastingPermitReleaseSchema,await ports.permits.release(permit,evidence,signal));
  if(value.id!==permit.id||value.taskId!==permit.taskId||value.candidateId!==permit.candidateId||value.bindingDigest!==permit.bindingDigest||value.evidenceDigest!==hash(evidence)||value.reason!==(evidence.state==='not_submitted'?'not_submitted':'terminal'))fail('CASTING_PERMIT_RELEASE');return value;
}
function checkedArchive(value:unknown,input:{reference:AnchorCastingTaskReference;taskId:string;record:CastingRecord;index:number;binding:CastingConnectionBinding;terminal:CastingTerminal;sha256:string;bytes:number;image:unknown;specification:'matched'|'mismatch'}):CastingArchive{
  const result=fingerprinted(CastingArchiveSchema,value),candidate=candidateIdentity(input.record,input.index);
  if(!equal(result.reference,input.reference)||result.taskId!==input.taskId||result.candidateId!==candidate.id||result.requestDigest!==candidate.requestDigest||result.bindingDigest!==input.binding.digest||result.promptId!==input.terminal.promptId||!equal(result.remoteFile,input.terminal.file)||result.media.sha256!==input.sha256||result.media.bytes!==input.bytes||!equal(result.media.image,input.image)||result.specification!==input.specification)fail('CASTING_ARCHIVE_BINDING');return result;
}

/** Paid submission, remote lifetime and verified archive are distinct journal steps; unknown effects never auto-reprompt. */
export function createAnchorCastingWorkflow(ports:CastingExecutionPorts,input:CastingWorkflowLimits):Workflow{
  const limits=captured(Limits,input,4096);
  return {name:ANCHOR_CASTING_WORKFLOW,version:ANCHOR_CASTING_WORKFLOW_VERSION,async run(raw,context){
    const reference=captured(AnchorCastingTaskReferenceSchema,raw),taskId=castingTaskId(reference);
    if(context.task.tenantId!==reference.tenantId||context.task.taskId!==taskId)fail('CASTING_TASK_REFERENCE');
    const {record}=await loadCastingExecution(ports,reference,context.signal),resolved=await resolveCastingConnection(ports,reference,record,context.signal),binding=resolved.binding,connector=resolved.connector;
    const bound=fingerprinted(CastingConnectionBindingSchema,await context.step('casting.connection',{kind:'replayable',input:encoded({reference,profileDigest:record.execution.profileDigest})},async()=>encoded(binding)));
    if(!equal(bound,binding))fail('CASTING_CONNECTION_CHANGED');
    const transfers:Array<z.infer<typeof CastingReferenceTransferSchema>>=[];
    for(const [index,asset] of record.preparation.references.entries()){
      const value=fingerprinted(CastingReferenceTransferSchema,await context.step(`casting.reference.${index}`,{kind:'replayable',input:encoded({reference,bindingDigest:binding.digest,asset}),timeoutMs:limits.transferTimeoutMs},async effect=>encoded(await ports.references.stage({reference,taskId,binding,asset},effect.signal))));
      if(value.taskId!==taskId||value.bindingDigest!==binding.digest||!equal(value.asset,asset.asset)||value.slot!==asset.slot||value.plannedInputName!==asset.plannedInputName||value.sha256!==asset.asset.sha256)fail('CASTING_REFERENCE_TRANSFER');transfers.push(value);
    }
    const outcomes=[];let stopReason:string|null=null;
    for(const [index,candidate] of record.execution.candidates.entries()){
      const base={reference,candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest};
      const permit=fingerprinted(CastingPermitSchema,await context.step(`casting.candidate.${index}.permit`,{kind:'replayable',input:encoded(base)},async effect=>encoded(await ports.permits.acquire({binding,taskId,candidateId:candidate.id},effect.signal))));
      if(permit.taskId!==taskId||permit.candidateId!==candidate.id||permit.bindingDigest!==binding.digest)fail('CASTING_PERMIT_BINDING');
      const priorStopReason=stopReason;
      const submission=captured(CastingSubmissionSchema,await context.step(`casting.candidate.${index}.submit`,{kind:'external',input:encoded({...base,callKey:candidate.callKey,compiledWorkflowDigest:candidate.compiledWorkflowDigest,transfers:transfers.map(value=>value.digest),priorStopReason})},async effect=>{
        if(priorStopReason!==null)return encoded({state:'not_submitted',candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,reason:priorStopReason});
        if(await ports.source.isCurrent(reference,record,effect.signal)!==true)return encoded({state:'not_submitted',candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,reason:'SOURCE_CHANGED'});
        await ports.permits.assertActive(permit,binding,effect.signal);
        for(const transfer of transfers)await ports.references.assertAvailable(transfer,binding,effect.signal);
        try{const job=await connector.submit(candidate.parameters as JsonObject,call(reference,binding,effect.signal,candidate.callKey));return encoded({state:'submitted',candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,promptId:job.id,callKey:candidate.callKey,stepKey:effect.idempotencyKey});}
        catch(error){if(error instanceof ModelError&&(error.outcome==='not_sent'||error.outcome==='rejected'))return encoded({state:'not_submitted',candidateId:candidate.id,requestDigest:candidate.requestDigest,bindingDigest:binding.digest,reason:error.outcome==='not_sent'?'CONNECTOR_NOT_SENT':'CONNECTOR_REJECTED'});throw error;}
      }));
      if(submission.candidateId!==candidate.id||submission.requestDigest!==candidate.requestDigest||submission.bindingDigest!==binding.digest||submission.state==='submitted'&&submission.callKey!==candidate.callKey)fail('CASTING_SUBMISSION_BINDING');
      if(submission.state==='not_submitted'){
        await context.step(`casting.candidate.${index}.release`,{kind:'replayable',input:encoded({permit,submission})},async effect=>encoded(await releasePermit(ports,permit,submission,effect.signal)));
        outcomes.push({candidateId:candidate.id,state:'not_submitted',reason:submission.reason,archiveDigest:null,specification:null});continue;
      }
      const terminal=fingerprinted(CastingTerminalSchema,await context.step(`casting.candidate.${index}.monitor`,{kind:'external',input:encoded({submission,bindingDigest:binding.digest}),timeoutMs:limits.monitorTimeoutMs},async effect=>{
        const deadline=Date.now()+limits.monitorTimeoutMs;
        while(Date.now()<deadline){const terminal=castingTerminal(await connector.poll(submission.promptId,call(reference,binding,effect.signal,candidate.callKey)),submission);if(terminal)return encoded(terminal);await delay(Math.min(limits.pollIntervalMs,Math.max(1,deadline-Date.now())),effect.signal);}
        return fail('CASTING_MONITOR_INCOMPLETE');
      }));
      if(terminal.candidateId!==candidate.id||terminal.promptId!==submission.promptId||terminal.bindingDigest!==binding.digest)fail('CASTING_TERMINAL_BINDING');
      await context.step(`casting.candidate.${index}.release`,{kind:'replayable',input:encoded({permit,terminal})},async effect=>encoded(await releasePermit(ports,permit,terminal,effect.signal)));
      if(terminal.state!=='remote_succeeded'||terminal.file===null){if(terminal.state==='rejected_output')stopReason='PRIOR_OUTPUT_CONTRACT_MISMATCH';outcomes.push({candidateId:candidate.id,state:terminal.state,reason:terminal.reason,archiveDigest:null,specification:null});continue;}
      const archive=fingerprinted(CastingArchiveSchema,await context.step(`casting.candidate.${index}.archive`,{kind:'external',input:encoded({...base,terminalDigest:terminal.digest}),timeoutMs:limits.archiveTimeoutMs},async effect=>{
        const downloaded=await connector.download(terminal.file!,call(reference,binding,effect.signal,candidate.callKey));if(downloaded.bytes.byteLength===0||downloaded.bytes.byteLength>MEDIA_BYTES)fail('CASTING_MEDIA_LIMIT');const bytes=new Uint8Array(downloaded.bytes),sha256=createHash('sha256').update(bytes).digest('hex'),image=captured(CastingImageProbeSchema,await ports.media.probe(new Uint8Array(bytes),effect.signal));
        const specification=image.width===record.preparation.resolution.width&&image.height===record.preparation.resolution.height?'matched' as const:'mismatch' as const;
        const expected={reference,taskId,record,index,binding,terminal,sha256,bytes:bytes.byteLength,image,specification};
        const ack=checkedArchive(await ports.media.archive({reference,taskId,candidateId:candidate.id,requestDigest:candidate.requestDigest,binding,terminal,sha256,image,bytes:new Uint8Array(bytes),specification},effect.signal),expected);
        const actual=await ports.media.read({reference,taskId,candidateId:candidate.id},effect.signal),storedBytes=actual.bytes;
        if(!(storedBytes instanceof Uint8Array)||storedBytes.byteLength!==bytes.byteLength||storedBytes.byteLength>MEDIA_BYTES)fail('CASTING_ARCHIVE_BYTES');const actualBytes=new Uint8Array(storedBytes);if(createHash('sha256').update(actualBytes).digest('hex')!==sha256)fail('CASTING_ARCHIVE_BYTES');
        const stored=checkedArchive(actual.receipt,expected),storedProbe=captured(CastingImageProbeSchema,await ports.media.probe(new Uint8Array(actualBytes),effect.signal));if(!equal(ack,stored)||!equal(storedProbe,image))fail('CASTING_ARCHIVE_READBACK');return encoded(stored);
      }));
      const expectedSpecification=archive.media.image.width===record.preparation.resolution.width&&archive.media.image.height===record.preparation.resolution.height?'matched':'mismatch';
      if(archive.candidateId!==candidate.id||archive.requestDigest!==candidate.requestDigest||archive.taskId!==taskId||archive.bindingDigest!==binding.digest||!equal(archive.reference,reference)||archive.promptId!==terminal.promptId||!equal(archive.remoteFile,terminal.file)||archive.specification!==expectedSpecification)fail('CASTING_CACHED_ARCHIVE');
      if(archive.specification==='mismatch')stopReason='PRIOR_OUTPUT_SPECIFICATION_MISMATCH';outcomes.push({candidateId:candidate.id,state:'archived',reason:archive.specification==='mismatch'?'RESOLUTION_MISMATCH':null,archiveDigest:archive.digest,specification:archive.specification});
    }
    return encoded({state:outcomes.every(value=>value.state==='archived'&&value.specification==='matched')?'archived':'blocked',preparationId:reference.preparationId,recordDigest:reference.recordDigest,candidateIds:record.execution.candidates.map(value=>value.id)});
  }};
}
