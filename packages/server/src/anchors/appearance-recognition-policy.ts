import {AgentError,AgentRegistry,ToolRegistry,createMethodDecisionDriver,type DecisionRequest,type DecisionContext} from '@camery/agents';
import {MethodRegistry,freeze,type MethodRunner} from '@camery/methods';
import {prepareAppearanceRecognition,createAppearanceRecognitionMethodPack} from '@camery/script/appearance/node';
import {AppearanceRecognitionTaskReferenceSchema} from '@camery/ir/appearance-recognition-run';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {appearanceRecognitionAgent,appearanceRecognitionDigest as hash,appearanceRecognitionReference,appearanceRecognitionTaskId,type AppearanceRecognitionRecord} from './appearance-recognition-record.js';
import {appearanceRecognitionCallId} from './appearance-recognition-result.js';
import type {Json} from '@camery/model-modes';

/** One deterministic policy compiler is shared by AgentRuntime and the actual journal reader. It invokes no runner. */
export function createAppearanceRecognitionPolicy(record:AppearanceRecognitionRecord,runner:Pick<MethodRunner,'run'>){
  const run=record.run,key=run.key,reference=appearanceRecognitionReference(run),prepared=prepareAppearanceRecognition(run.source),execution=run.profile.execution,owner=appearanceRecognitionAgent(run.profile,run.method),agents=new AgentRegistry(),tools=new ToolRegistry(),agent=agents.register(owner.definition),methods=new MethodRegistry(),method=methods.register(createAppearanceRecognitionMethodPack());
  const profile=freeze({tenantId:key.tenantId,connectionId:execution.connectionId,modeDigest:execution.modeDigest,modelIdentity:execution.modelIdentity,evidence:execution.evidence});
  const base=createMethodDecisionDriver(agents,tools,agent,methods,method,runner,profile,{modelTier:'balanced',currency:execution.currency,reservation:execution.reservation,...(execution.pricing?{pricing:execution.pricing}:{})});
  function resolve(request:Readonly<DecisionRequest>,call:Readonly<DecisionContext>):DecisionRequest{
    const actual=captureProjectCommand(AppearanceRecognitionTaskReferenceSchema,request.untrustedSource,'appearance recognition decision reference',8192);if(hash(actual)!==hash(reference)||call.tenantId!==key.tenantId||call.taskId!==appearanceRecognitionTaskId(key)||call.idempotencyKey!==appearanceRecognitionCallId(key))throw new AgentError('APPEARANCE_CALL_BINDING','not_sent');return {...request,untrustedSource:prepared.input as unknown as Json};
  }
  const driver={...base,digest:hash({driver:base.digest,runDigest:run.digest,inputDigest:prepared.inputDigest,referenceProtocol:1,freshSourcePolicy:1}),requestDigest(request:Readonly<DecisionRequest>,call:Readonly<DecisionContext>){return base.requestDigest!(resolve(request,call),call);},decide(request:Readonly<DecisionRequest>,call:Readonly<DecisionContext>){return base.decide(resolve(request,call),call);}};
  const binding={tenantId:key.tenantId,taskId:appearanceRecognitionTaskId(key),projectId:key.projectKey,objectIds:[run.source.context.episode.id,run.source.context.character.id],stage:'storyboard',writers:[],taskBudget:owner.budget,projectAllocation:owner.budget,allocationId:record.receipt.budget.allocationId};
  const driverProfile={identity:driver.identity,digest:driver.digest,evidence:driver.evidence,reservation:driver.reservation,currency:driver.currency,...(driver.model?{model:driver.model}:{})},policy={agent,binding,driver:driverProfile,inputDigest:hash(reference)},request={trusted:{agent,instructions:owner.definition.instructions,tools:[],objectIds:binding.objectIds},untrustedSource:reference,observations:[]};
  const decisionInput=freeze({policy,name:driver.identity,pin:driver.digest,input:request,reservation:execution.reservation,modelRequest:{callId:appearanceRecognitionCallId(key),inputDigest:run.inputDigest}});
  return {prepared,reference,owner,agents,tools,agent,methods,method,profile,driver,binding,decisionInput};
}
