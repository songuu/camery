import {z} from 'zod';
import {ShotFrameQuerySchema,ShotFrameContextSchema,type ShotFrameContext} from './shot-frame-context.js';
import {ModePinSchema,ModeSlotNameSchema,ModeResolutionSchema} from './model-mode.js';
import {DirectorPlanHashSchema} from './director-plan.js';
import {AnchorAssetSchema} from './anchors.js';
import {RevisionRef} from './legacy/v05-schema.js';
import {jsonEqual} from './storyboard-native-match.js';

export const SHOT_FRAME_PROMPT_QUERY_BYTES=131072,SHOT_FRAME_PROMPT_RESULT_BYTES=2097152;
export const SHOT_FRAME_COMPILER_VERSION='adopted-shot-frame-prompt-v2' as const;
const Text=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
export const ShotFramePromptQuerySchema=ShotFrameQuerySchema.safeExtend({contextDigest:DirectorPlanHashSchema,expectedModeCatalogDigest:DirectorPlanHashSchema,mode:ModePinSchema,aspectRatio:Text(64).refine(value=>/^[1-9][0-9]*:[1-9][0-9]*$(?![\s\S])/.test(value)),resolution:ModeResolutionSchema,sceneSlot:ModeSlotNameSchema.nullable(),instructions:Text(16000)});
export type ShotFramePromptQuery=z.infer<typeof ShotFramePromptQuerySchema>;
const Reference=z.strictObject({id:z.string().min(1).max(256),slot:ModeSlotNameSchema,rank:z.literal(0),view:RevisionRef,asset:AnchorAssetSchema.refine(value=>value.mediaType==='image')});
export const ShotFramePromptBodySchema=z.strictObject({contractVersion:z.literal(1),projectKey:ShotFrameContextSchema.shape.projectKey,query:ShotFramePromptQuerySchema,requestDigest:DirectorPlanHashSchema,contextDigest:DirectorPlanHashSchema,source:ShotFrameContextSchema.shape.source,compilerVersion:z.literal(SHOT_FRAME_COMPILER_VERSION),modeCatalogDigest:DirectorPlanHashSchema,
  compiled:z.strictObject({text:Text(1048576).refine(value=>value.length>0),references:z.array(Reference.pick({id:true,slot:true,rank:true})).max(1),modeDigest:DirectorPlanHashSchema,layer:z.literal('keyframe'),warnings:z.array(Text(128)).max(32)}),references:z.array(Reference).max(1),editedFields:z.array(z.literal('instructions')).max(1),meaning:z.literal('compiled_prompt_only'),mediaProof:z.literal('not_loaded'),generationState:z.literal('not_requested'),budgetState:z.literal('not_reserved')});
export const ShotFramePromptResultSchema=ShotFramePromptBodySchema.extend({digest:DirectorPlanHashSchema});
export type ShotFramePromptResult=z.infer<typeof ShotFramePromptResultSchema>;

/** Complete binding to original compile intent; a prompt preview never grants preparation or execution authority. */
export function shotFramePromptMatches(query:ShotFramePromptQuery,value:ShotFramePromptResult,context?:ShotFrameContext):boolean{
  const source=value.source,pins=new Map(source.readSet.map(pin=>[pin.id,pin.version]));
  if(!jsonEqual(value.query,query)||value.contextDigest!==query.contextDigest||value.modeCatalogDigest!==query.expectedModeCatalogDigest||source.projectId!==query.expectedProjectId||source.snapshotRevision!==query.expectedSnapshotRevision||source.writeVersion!==query.expectedWriteVersion||value.compiled.modeDigest!==query.mode.digest||!jsonEqual(value.editedFields,query.instructions===''?[]:['instructions'])||[query.shot,...(query.style?[query.style]:[]),...query.props].some(pin=>pins.get(pin.id)!==pin.version))return false;
  if(query.sceneSlot===null?value.references.length!==0:value.references.length!==1)return false;
  if(value.references.some(ref=>ref.slot!==query.sceneSlot||ref.id!==`asset:${ref.asset.assetId}:${ref.asset.assetVersion}:${ref.asset.sha256}`||pins.get(ref.view.id)!==ref.view.version||pins.get(ref.asset.assetId)!==ref.asset.assetVersion)||!jsonEqual(value.compiled.references,value.references.map(({id,slot,rank})=>({id,slot,rank}))))return false;
  if(context&&(value.projectKey!==context.projectKey||context.digest!==query.contextDigest||!jsonEqual(source,context.source)||!jsonEqual(value.references,context.imageInputs.map((ref,index)=>({id:`asset:${ref.asset.assetId}:${ref.asset.assetVersion}:${ref.asset.sha256}`,slot:query.sceneSlot,rank:index,view:ref.view,asset:ref.asset})))))return false;
  return true;
}
