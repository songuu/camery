import {AgentError,AgentRuntime,AgentRunReportSchema,createBudgetedAgentWorkflow,type BudgetLedger} from '@camery/agents';
import {MethodRunner,createStructuredGenerationExecutor,type ModelSession} from '@camery/methods';
import type {Json,TaskKey,Workflow} from '@camery/durable';
import {createAppearanceRecognizedCandidate} from '@camery/script/appearance/node';
import {AppearanceRecognitionTaskReferenceSchema,APPEARANCE_RECOGNITION_WORKFLOW,APPEARANCE_RECOGNITION_WORKFLOW_VERSION,type AppearanceRecognitionTaskReference} from '@camery/ir/appearance-recognition-run';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {appearanceRecognitionDigest as hash,appearanceRecognitionTaskId,type AppearanceRecognitionRecord} from './appearance-recognition-record.js';
import {createAppearanceRecognitionPolicy} from './appearance-recognition-policy.js';
import {captureAppearanceRecognitionResult,appearanceRecognitionReferenceKey,appearanceRecognitionCallId,appearanceRecognitionResultDigest as resultHash,appearanceRecognitionResultReference,APPEARANCE_RECOGNITION_PERSIST_STEP} from './appearance-recognition-result.js';
import type {PostgresAppearanceRecognitionExecution} from './appearance-recognition-execution.js';

const encode=(input:unknown)=>JSON.parse(JSON.stringify(input)) as Json;
export interface AppearanceRecognitionWorkflowOptions{
  readonly tenantId:string;
  readonly execution:Pick<PostgresAppearanceRecognitionExecution,'load'|'assertReady'|'save'>;
  readonly ledger:BudgetLedger;
  /** Current trusted-host delegation, separate from read access or any model/source JSON. */
  readonly canExecute:(reference:Readonly<AppearanceRecognitionTaskReference>,signal:AbortSignal)=>Promise<boolean>;
  readonly sessionFor:(binding:Readonly<{tenantId:string;projectKey:string;execution:AppearanceRecognitionRecord['run']['profile']['execution']}>,task:Readonly<TaskKey>)=>Promise<ModelSession>;
}
/** Complete original journal replay; only a new decision invokes the current host/source/held-budget gate. */
export function createAppearanceRecognitionWorkflow(options:AppearanceRecognitionWorkflowOptions):Workflow{
  const tenantId=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema.shape.tenantId,options.tenantId,'appearance recognition workflow tenant',1024),load=options.execution.load.bind(options.execution),ready=options.execution.assertReady.bind(options.execution),save=options.execution.save.bind(options.execution),canExecute=options.canExecute.bind(options),sessionFor=options.sessionFor.bind(options),ledger={allocate:options.ledger.allocate.bind(options.ledger)};
  return {name:APPEARANCE_RECOGNITION_WORKFLOW,version:APPEARANCE_RECOGNITION_WORKFLOW_VERSION,async run(input,context){
    const reference=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,input,'appearance recognition workflow input',8192),key=appearanceRecognitionReferenceKey(reference),task=Object.freeze({tenantId:key.tenantId,taskId:appearanceRecognitionTaskId(key)});if(reference.tenantId!==tenantId||context.task.tenantId!==task.tenantId||context.task.taskId!==task.taskId)throw new ProjectApplicationError('CONFLICT','appearance recognition exact task authority');context.signal.throwIfAborted();
    const frame=await load(reference,context.signal),record=frame.record;if(record.run.digest!==reference.runDigest)throw new ProjectApplicationError('CONFLICT','appearance recognition original workflow run');
    async function allowed(signal:AbortSignal){try{signal.throwIfAborted();if(await canExecute(reference,signal)!==true)throw new AgentError('APPEARANCE_EXECUTION_FORBIDDEN','not_sent');signal.throwIfAborted();}catch(problem){if(problem instanceof AgentError)throw problem;throw new AgentError(signal.aborted?'ABORTED':'APPEARANCE_AUTHORITY_UNAVAILABLE','not_sent');}}
    // The policy object is assigned before the runtime can invoke this runner; construction itself has no effects.
    const runner:Pick<MethodRunner,'run'>={async run(pin,body,call){
      if(hash(pin)!==hash(policy.method)||resultHash(body)!==resultHash(policy.prepared.input)||call.tenantId!==key.tenantId||call.connectionId!==policy.profile.connectionId||call.modeDigest!==policy.profile.modeDigest||call.idempotencyKey!==appearanceRecognitionCallId(key))throw new AgentError('APPEARANCE_CALL_BINDING','not_sent');
      if(frame.candidate)throw new AgentError('APPEARANCE_ORIGINAL_RESULT_REQUIRES_REPLAY','not_sent');await allowed(call.signal);
      let session:ModelSession;try{call.signal.throwIfAborted();session=await sessionFor(Object.freeze({tenantId:key.tenantId,projectKey:key.projectKey,execution:record.run.profile.execution}),task);}catch{throw new AgentError(call.signal.aborted?'ABORTED':'APPEARANCE_SESSION_UNAVAILABLE','not_sent');}
      try{const profile=Object.getOwnPropertyDescriptor(session,'profile');if(!profile||!('value'in profile)||hash(profile.value)!==hash(policy.profile))throw new Error();}catch{throw new AgentError('APPEARANCE_MODEL_BINDING','not_sent');}
      // The decision step is already open and owns its original call key. No DB lock survives this guard.
      await allowed(call.signal);try{await ready(reference,call.signal);}catch{throw new AgentError(call.signal.aborted?'ABORTED':'APPEARANCE_SOURCE_UNAVAILABLE','not_sent');}await allowed(call.signal);
      return new MethodRunner(policy.methods,[createStructuredGenerationExecutor(session)]).run(pin,body,call);
    }};
    const policy=createAppearanceRecognitionPolicy(record,runner),inner=createBudgetedAgentWorkflow({name:APPEARANCE_RECOGNITION_WORKFLOW,version:APPEARANCE_RECOGNITION_WORKFLOW_VERSION,runtime:new AgentRuntime(policy.agents,policy.tools,policy.driver),agent:policy.agent,ledger,planFor:async()=>({projectId:key.projectKey,objectIds:policy.binding.objectIds,stage:policy.binding.stage,writers:[],taskBudget:policy.owner.budget,allocationBudget:policy.owner.budget,allocationId:record.receipt.budget.allocationId})});
    const report=captureProjectCommand(AgentRunReportSchema,await inner.run(encode(reference),context),'appearance recognition original agent report',1_048_576);if(report.state!=='candidate')return encode({state:'blocked',reason:report.reason,runDigest:reference.runDigest,charged:report.charged,usageUnknown:report.usageUnknown});
    const model=report.spans.length===1&&report.spans[0]?.kind==='decision'?report.spans[0].modelCall:undefined;if(!model||model.callId!==appearanceRecognitionCallId(key))throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition actual model span');
    const candidate=captureAppearanceRecognitionResult(record,createAppearanceRecognizedCandidate(record.run.source,report.output,model));if(frame.candidate&&resultHash(frame.candidate)!==resultHash(candidate))throw new ProjectApplicationError('CONFLICT','appearance recognition original saved result');const resultReference=appearanceRecognitionResultReference(reference,candidate);
    const persisted=await context.step(APPEARANCE_RECOGNITION_PERSIST_STEP,{kind:'replayable',input:encode(resultReference)},async effect=>{effect.signal.throwIfAborted();const actual=await save(reference,candidate,effect.idempotencyKey,effect.signal);if(resultHash(actual)!==resultHash(candidate))throw new ProjectApplicationError('STORAGE_FAILED','appearance recognition persisted original result');return encode(resultReference);});if(hash(persisted)!==hash(resultReference))throw new ProjectApplicationError('CONFLICT','appearance recognition result journal');
    // A source change cannot discard a recorded completion. Actual review/adoption are separate user operations.
    return encode({state:'awaiting_review',...resultReference,sourceCurrent:'not_loaded',budgetCurrent:'not_loaded',nativeEffect:'not_requested',mediaEffect:'not_requested'});
  }};
}
