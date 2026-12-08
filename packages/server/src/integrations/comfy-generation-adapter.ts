import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ComfyWorkflowTemplate,ComfyUiConnector,ModelError,type ComfyParameterMapping,type HttpTransport,type JsonObject} from '@camery/model-modes';
import {GenerationConnectionPinSchema,GenerationPrepareCommandSchema,GenerationPreparedInputSchema,GenerationInputReceiptSchema,GenerationPreparationSchema,GenerationOperationSchema,GENERATION_COMMAND_BYTES,GENERATION_PREPARATION_BYTES,type GenerationPrepareCommand,type GenerationPreparedInput,type GenerationPreparation,type GenerationOperation} from '@camery/ir/integration-generation';
import {WorkbenchGenerationLinkSchema,type WorkbenchGenerationLink} from '@camery/ir/workbench-generation-link';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture,GenerationError} from './generation-data.js';
import type {GenerationSubmission} from '@camery/ir/integration-generation';
export type {GenerationSubmission} from '@camery/ir/integration-generation';

const Parameter=z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/);
export const ComfyGenerationBindingsSchema=z.strictObject({prompt:Parameter,width:Parameter,height:Parameter,seed:Parameter,sceneImage:Parameter.optional()}).refine(value=>new Set(Object.values(value)).size===Object.values(value).length);
const Bindings=ComfyGenerationBindingsSchema;
type Binding=z.infer<typeof GenerationConnectionPinSchema>;
export interface ComfyGenerationProfile{binding:Binding;workflowBytes:Uint8Array;mappings:ComfyParameterMapping[];bindings:z.infer<typeof Bindings>}
/** Trusted worker gates must prove current execution ownership, source/input/configuration and budget before I/O. Gates themselves perform no provider submission. */
export interface GenerationExecutionGate{beforeSubmit(preparation:GenerationPreparation,operation:GenerationOperation,signal:AbortSignal):Promise<void>;beforeObserve(preparation:GenerationPreparation,operation:GenerationOperation,remoteId:string,signal:AbortSignal):Promise<void>}
/** Installed workflow only. All remote I/O is an explicit method call using the captured original connection; no internal retries or upload fallback. */
export class ComfyFrameWorkflow{
  readonly binding:Binding;private readonly template:ComfyWorkflowTemplate;private readonly parameters:z.infer<typeof Bindings>;
  constructor(profile:ComfyGenerationProfile){
    this.binding=generationCapture(GenerationConnectionPinSchema,profile.binding,GENERATION_COMMAND_BYTES);this.parameters=generationCapture(Bindings,profile.bindings,4096);
    if(!(profile.workflowBytes instanceof Uint8Array)||profile.workflowBytes.byteLength===0||profile.workflowBytes.byteLength>4194304)throw new GenerationError('INPUT_LIMIT','complete installed workflow file');
    const bytes=new Uint8Array(profile.workflowBytes);if(createHash('sha256').update(bytes).digest('hex')!==this.binding.workflowDigest)throw new GenerationError('CONFLICT','original workflow raw bytes');let workflow:unknown;try{workflow=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new GenerationError('INVALID_INPUT','API workflow UTF-8 JSON');}
    const captured=generationCapture(z.record(z.string(),z.unknown()),workflow,4194304);this.template=new ComfyWorkflowTemplate({workflow:captured as JsonObject,mappings:profile.mappings});
  }
  prepare(input:{source:WorkbenchGenerationLink;command:GenerationPrepareCommand;inputs:z.infer<typeof GenerationInputReceiptSchema>[]}):GenerationPreparedInput{
    const source=generationCapture(WorkbenchGenerationLinkSchema,input.source,2359296),command=generationCapture(GenerationPrepareCommandSchema,input.command,GENERATION_COMMAND_BYTES),inputs=generationCapture(z.array(GenerationInputReceiptSchema).max(1),input.inputs,8192),refs=source.compiled.references;
    if(!jsonEqual(command.connection,this.binding)||!jsonEqual(source.compiled.query.mode,this.binding.mode)||source.command.linkId!==command.linkId||source.commandDigest!==command.linkCommandDigest||source.compiled.digest!==command.compiledDigest||inputs.length!==refs.length||inputs.some((value,index)=>{const ref=refs[index]!;return value.slot!==ref.slot||value.assetId!==ref.asset.assetId||value.assetVersion!==ref.asset.assetVersion||value.sha256!==ref.asset.sha256;}))throw new GenerationError('CONFLICT','original frame compilation, connection and staged image identity');
    const p=this.parameters,q=source.compiled.query,parameters:JsonObject={[p.prompt]:source.compiled.compiled.text,[p.width]:q.resolution.width,[p.height]:q.resolution.height,[p.seed]:command.seed};
    if(inputs.length){if(!p.sceneImage)throw new GenerationError('CONFLICT','installed profile has no declared image mapping');parameters[p.sceneImage]=inputs[0]!.providerName;}else if(p.sceneImage)throw new GenerationError('CONFLICT','declared image mapping requires an actual staged input');
    return generationCapture(GenerationPreparedInputSchema,{source,connection:this.binding,workflow:this.template.compile(parameters),inputs},GENERATION_PREPARATION_BYTES-32768);
  }
}

/** Explicit remote adapter. Pure workflow preparation has no transport or permissive execution gate. */
export class ComfyGenerationAdapter extends ComfyFrameWorkflow{
  private readonly beforeSubmit:GenerationExecutionGate['beforeSubmit'];private readonly beforeObserve:GenerationExecutionGate['beforeObserve'];
  constructor(private readonly transport:HttpTransport,profile:ComfyGenerationProfile,gate:GenerationExecutionGate){super(profile);if(typeof gate?.beforeSubmit!=='function'||typeof gate?.beforeObserve!=='function')throw new GenerationError('INVALID_INPUT','explicit generation execution gates required');this.beforeSubmit=gate.beforeSubmit.bind(gate);this.beforeObserve=gate.beforeObserve.bind(gate);}
  private connector(prepared:GenerationPreparation,operation:GenerationOperation){
    const p=generationCapture(GenerationPreparationSchema,prepared,GENERATION_PREPARATION_BYTES),o=generationCapture(GenerationOperationSchema,operation,GENERATION_COMMAND_BYTES);
    if(!jsonEqual(p.input.connection,this.binding)||!jsonEqual(o.connection,this.binding)||!jsonEqual(p.scope,o.scope)||p.preparationId!==o.preparationId||p.requestDigest!==o.requestDigest)throw new GenerationError('CONFLICT','original operation and captured connection');
    return {prepared:p,operation:o,connector:new ComfyUiConnector(this.transport,{workflow:p.input.workflow as JsonObject,mappings:[]}),context:{tenantId:p.scope.tenantId,connectionId:this.binding.connectionId,modeDigest:this.binding.mode.digest,idempotencyKey:o.providerOperationId}};
  }
  async submit(prepared:GenerationPreparation,operation:GenerationOperation,signal:AbortSignal):Promise<GenerationSubmission>{
    let call:ReturnType<ComfyGenerationAdapter['connector']>;try{call=this.connector(prepared,operation);}catch{return {kind:'not_sent',reason:'ORIGINAL_BINDING_INVALID'};}
    try{await this.beforeSubmit(call.prepared,call.operation,signal);}catch{return {kind:'not_sent',reason:'EXECUTION_GATE_BLOCKED'};}if(signal.aborted)return {kind:'not_sent',reason:'ABORTED_BEFORE_SUBMISSION'};
    try{const job=await call.connector.submit({},{...call.context,signal});return job.state==='unknown'?{kind:'unknown',remoteId:job.id,reason:'REMOTE_RECEIPT_UNCERTAIN'}:{kind:'accepted',remoteId:job.id,state:job.state};}catch(problem){if(problem instanceof ModelError&&problem.outcome==='not_sent')return {kind:'not_sent',reason:problem.code};if(problem instanceof ModelError&&problem.outcome==='rejected')return {kind:'rejected',reason:problem.code};return {kind:'unknown',remoteId:null,reason:problem instanceof ModelError?problem.code:'REMOTE_RESULT_UNKNOWN'};}
  }
  async observe(prepared:GenerationPreparation,operation:GenerationOperation,remoteId:string,signal:AbortSignal){const call=this.connector(prepared,operation);await this.beforeObserve(call.prepared,call.operation,remoteId,signal);return call.connector.poll(remoteId,{...call.context,signal});}
}
