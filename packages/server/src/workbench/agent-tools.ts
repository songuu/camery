import {AgentError,WORKBENCH_AGENT_TOOL_NAMES,createWorkbenchAgentDefinition,type HostTool,type ToolContext,type ToolRegistry,type AgentRegistry} from '@camery/agents';
import type {OutputContract} from '@camery/methods';
import {AccessError} from '@camery/access';
import {ShotRevisionError} from '@camery/ir/shot-revision';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {WorkbenchAgentApplication} from './agent-application.js';
import {WorkbenchAgentEnvelopeSchema,WORKBENCH_AGENT_BYTES} from './agent-contracts.js';

const object=(properties:Record<string,OutputContract>,required=Object.keys(properties)):OutputContract=>({type:'object',properties,required,additionalProperties:false});
const text=(maximum:number):OutputContract=>({type:'string',minLength:1,maxLength:maximum});
const pin=object({id:{type:'string',minLength:26,maxLength:26},version:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}});
const fields=object({displayNo:{type:['string','null'],minLength:1,maxLength:256},visualPurpose:text(4000),action:text(16384),plannedSeconds:{type:'number',minimum:Number.MIN_VALUE},continuityBreak:{type:['string','null'],minLength:1,maxLength:4000},productionTier:{type:['string','null'],enum:[...NativeShotSchema.shape.production_tier.unwrap().options,null]},orderKey:{...text(1024),description:'ASCII digits and Latin letters only; preserve the captured scene ordering and use preview for every change.'}},[]);
const edits={type:'array' as const,items:object({shot:pin,fields}),minItems:1,maxItems:8};
const output=object({payload:text(WORKBENCH_AGENT_BYTES),targetIds:{type:'array',items:pin.properties!.id!,minItems:1,maxItems:8}});
/** Four explicit tools backed by the original native stores. Input cannot choose an author, project, baseline or operation key. */
export function createWorkbenchAgentTools(application:WorkbenchAgentApplication,currency:string):readonly HostTool[]{
  const commands=[object({}),object({edits}),object({edits,previewDigest:{type:'string',minLength:64,maxLength:64}}),object({candidateId:pin.properties!.id!},[])] as const;
  const descriptions=[
    'Read the fixed authorized native shot-field projection. payload is complete JSON for editable fields and matching locks only; native media and unrelated objects are not included.',
    'Preview bounded shot-field edits at the fixed complete projection. Read payload.status, differences, issues and warnings. Returns previewDigest; creates no candidate or formal write.',
    'Submit exactly the previewed edits as the task agent_run author. One original intent per task/grant; replay restores it. Never adopts, unlocks, uploads, generates or reserves fees.',
    'Read this task original candidate without resubmitting. Omit candidateId to locate the original fixed intent after an unknown result. unresolved never proves that no execution occurred.'
  ];
  const actions=[(_input:unknown,context:Readonly<ToolContext>)=>application.read(context),(input:unknown,context:Readonly<ToolContext>)=>application.preview(input,context),(input:unknown,context:Readonly<ToolContext>)=>application.submit(input,context),(input:unknown,context:Readonly<ToolContext>)=>application.inspect(input,context)];
  return Object.freeze(WORKBENCH_AGENT_TOOL_NAMES.map((name,index):HostTool=>({definition:{name,version:'1.0.0',description:descriptions[index]!,inputSchema:commands[index]!,outputSchema:output,effect:index===2?'candidate':'read',objectType:'workbench-shot-fields',reservation:{tokens:0,costMicros:0},currency},resources:()=>application.resourceIds,outputResources:value=>WorkbenchAgentEnvelopeSchema.parse(value).targetIds,async execute(input,context){
    try{const value=await actions[index]!(input,context);return {output:{payload:value.payload,targetIds:value.targetIds},usage:{tokens:0,costMicros:0}};}
    catch(problem){if(problem instanceof AccessError||problem instanceof ProjectApplicationError||problem instanceof ShotRevisionError)throw new AgentError(problem.code);throw problem;}
  }})));
}
/** Host wiring only; passing actual registries fixes the same tools and profile consumed by createModelDecisionDriver. */
export function installWorkbenchAgent(options:{application:WorkbenchAgentApplication;agents:AgentRegistry;tools:ToolRegistry;maxTokens:number;maxCostMicros:number;currency:string}){
  const pins=createWorkbenchAgentTools(options.application,options.currency).map(tool=>options.tools.register(tool));
  const agent=options.agents.register(createWorkbenchAgentDefinition({tools:pins,maxTokens:options.maxTokens,maxCostMicros:options.maxCostMicros,currency:options.currency}));
  return Object.freeze({agent,tools:Object.freeze(pins),objectIds:options.application.resourceIds,writer:Object.freeze({objectType:'workbench-shot-fields',agentId:'workbench-shot-editor'})});
}
