import {z} from 'zod';
import {MethodError,MethodRegistry} from '@camery/methods';
import {ModelReceiptSchema,Pin,captureContext,digest,freeze,prepareStructuredGenerationRequest,type MethodRunner,type MethodPin} from '@camery/methods';
import {ModelError,type CallContext,type Json,type Outcome} from '@camery/model-modes';
import {AppearanceRecognitionOutputSchema,APPEARANCE_RECOGNITION_OUTPUT_BYTES,AppearanceRecognitionError,type AppearanceRecognitionSource} from '@camery/ir/appearance-recognition';
import {matchAppearanceRecognitionEvidence} from '@camery/ir/appearance-recognition-evidence';
import {captureAppearance,captureAppearanceRecognitionSource} from './source.js';
import {createAppearanceRecognitionMethodPack} from './method-assets.js';

const GENERATED_BYTES=2_097_152;
const Execution=z.strictObject({status:z.literal('candidate'),method:Pin,output:z.unknown(),trace:z.array(z.strictObject({tool:z.literal('method.generate'),effect:z.enum(['read','paid']),network:z.boolean(),evidence:z.enum(['live_model','synthetic_replay']),status:z.literal('completed'),modelCall:ModelReceiptSchema})).length(1)});
const Generated=z.strictObject({contractVersion:z.literal(1),source:z.unknown(),method:Pin,output:AppearanceRecognitionOutputSchema,outputDigest:z.string().length(64),model:ModelReceiptSchema,status:z.literal('candidate'),reviewState:z.literal('not_reviewed'),nativeEffect:z.literal('not_requested'),mediaEffect:z.literal('not_requested'),digest:z.string().length(64)});
export type AppearanceRecognizedCandidate=Omit<z.infer<typeof Generated>,'source'>&{source:AppearanceRecognitionSource};

export function prepareAppearanceRecognition(input:unknown){
  const source=captureAppearanceRecognitionSource(input),pack=createAppearanceRecognitionMethodPack(),registry=new MethodRegistry(),method=registry.register(pack),modelInput={sourceDigest:source.digest,contextDigest:source.contextDigest,context:source.context},request=prepareStructuredGenerationRequest(pack,modelInput as unknown as Json),inputDigest=digest({messages:request.messages,outputSchema:request.outputSchema});
  return freeze({source,method,input:modelInput,inputDigest});
}
function build(prepared:ReturnType<typeof prepareAppearanceRecognition>,raw:unknown,modelInput:unknown):AppearanceRecognizedCandidate{
  const model=captureAppearance(ModelReceiptSchema,modelInput,'original model receipt',16_384),output=matchAppearanceRecognitionEvidence(prepared.source.context,prepared.source.contextDigest,captureAppearance(AppearanceRecognitionOutputSchema,raw,'bounded recognition output',APPEARANCE_RECOGNITION_OUTPUT_BYTES));
  if(model.tenantId!==prepared.source.tenantId||model.outputDigest!==digest(output)||model.inputDigest!==prepared.inputDigest)throw new AppearanceRecognitionError('CONFLICT','original model input and output receipt');
  const body={contractVersion:1 as const,source:prepared.source,method:prepared.method,output,outputDigest:digest(output),model,status:'candidate' as const,reviewState:'not_reviewed' as const,nativeEffect:'not_requested' as const,mediaEffect:'not_requested' as const};
  return captureAppearance(Generated,{...body,digest:digest(body)},'complete recognition proposal',GENERATED_BYTES) as AppearanceRecognizedCandidate;
}
/** Reconstruct a recorded completion without another model call. The caller must establish actual journal/source authority. */
export function createAppearanceRecognizedCandidate(source:unknown,output:unknown,model:unknown){return build(prepareAppearanceRecognition(source),output,model);}
export function captureAppearanceRecognizedCandidate(source:unknown,input:unknown):AppearanceRecognizedCandidate{
  const raw=captureAppearance(Generated,input,'stored complete recognition proposal',GENERATED_BYTES),prepared=prepareAppearanceRecognition(source),value=build(prepared,raw.output,raw.model);
  if(digest(raw)!==digest(value))throw new AppearanceRecognitionError('CONFLICT','complete recorded recognition proposal');return value;
}
/** Explicit host use only. Durable intent, current native source, budgets and unknown-call recovery remain host responsibilities. */
export async function generateAppearanceRecognition(options:{source:unknown;method:MethodPin;runner:Pick<MethodRunner,'run'>;call:CallContext}):Promise<AppearanceRecognizedCandidate>{
  let prepared:ReturnType<typeof prepareAppearanceRecognition>,method:MethodPin,call:Readonly<CallContext>,run:MethodRunner['run'];
  try{
    prepared=prepareAppearanceRecognition(options.source);method=captureAppearance(Pin,options.method,'fixed recognition method pin',2048);
    const fields:Record<string,unknown>={};for(const name of ['tenantId','connectionId','modeDigest','idempotencyKey','signal']){const descriptor=Object.getOwnPropertyDescriptor(options.call,name);if(!descriptor||!('value'in descriptor))throw new Error();fields[name]=descriptor.value;}call=captureContext(fields as unknown as CallContext,'appearance recognition call');run=options.runner.run.bind(options.runner);
    if(call.tenantId!==prepared.source.tenantId||digest(method)!==digest(prepared.method))throw new AppearanceRecognitionError('CONFLICT','fixed original method and tenant');if(call.signal.aborted)throw new Error();
  }catch(problem){throw new MethodError(problem instanceof AppearanceRecognitionError?problem.code:'INVALID_INPUT','appearance recognition preflight','not_sent');}
  let result:unknown;try{result=await run(method,prepared.input as unknown as Json,call);}catch(problem){if(problem instanceof MethodError||problem instanceof ModelError)throw problem;throw new MethodError('EXECUTION_FAILED','appearance recognition model call','unknown');}
  let outcome:Outcome='unknown';
  try{
    const execution=captureAppearance(Execution,result,'original recognition execution',APPEARANCE_RECOGNITION_OUTPUT_BYTES+32_768),trace=execution.trace[0]!,model=trace.modelCall;
    if(model.tenantId!==call.tenantId||model.connectionId!==call.connectionId||model.modeDigest!==call.modeDigest||model.callId!==call.idempotencyKey)throw new AppearanceRecognitionError('CONFLICT','original model call scope');outcome=model.evidence==='live_model'?'completed':'not_applicable';
    if(digest(execution.method)!==digest(method)||model.evidence!==trace.evidence||trace.network!==(model.evidence==='live_model')||trace.effect!==(model.evidence==='live_model'?'paid':'read'))throw new AppearanceRecognitionError('CONFLICT','model trace and fixed method');call.signal.throwIfAborted();return build(prepared,execution.output,model);
  }catch(problem){throw new MethodError(call.signal.aborted?'ABORTED':problem instanceof AppearanceRecognitionError?problem.code:'INVALID_OUTPUT','appearance recognition result',outcome);}
}
