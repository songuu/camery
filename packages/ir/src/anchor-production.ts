import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {VoiceAnchorSpecSchema} from './anchor-voice.js';

const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const Pin=z.strictObject({id:StableId,version:Revision});
const Text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const SceneAnchorSpecSchema=z.strictObject({kind:z.literal('scene'),scene:Pin,location:Pin,
  axis:z.strictObject({fromSpotId:StableId,toSpotId:StableId,description:Text(1000)}).refine(value=>value.fromSpotId!==value.toSpotId,{message:'An axis requires two distinct location spots'}),
  lightingSentence:Text(1000)
});
export const PropAnchorSpecSchema=z.strictObject({kind:z.literal('prop'),physicalSize:z.strictObject({value:z.number().positive().max(1_000_000_000),unit:z.enum(['mm','cm','m']),description:Text(500)})});
export const StyleAnchorSpecSchema=z.strictObject({kind:z.literal('style'),anchorText:Text(4000),frameText:Text(4000)});
/** Optional, without defaults: old native objects and frozen command hashes retain their exact shape. */
export const AnchorProductionSchema=z.discriminatedUnion('kind',[SceneAnchorSpecSchema,PropAnchorSpecSchema,StyleAnchorSpecSchema,VoiceAnchorSpecSchema]);
export const SceneViewOrientationSchema=z.enum(['forward','reverse','wide']);
export type AnchorProduction=z.infer<typeof AnchorProductionSchema>;
export type SceneAnchorSpec=z.infer<typeof SceneAnchorSpecSchema>;
export type SceneViewOrientation=z.infer<typeof SceneViewOrientationSchema>;

export function anchorProductionKindIssue(root:{kind:string;production?:AnchorProduction|undefined}):string|null{
  const spec=root.production;if(!spec)return null;
  return root.kind===(spec.kind==='scene'?'set':spec.kind)?null:'Production fields must match their scene, prop or style root category';
}

/** Checks the exact pinned declarations, including old versions supplied by the native history owner. */
export function sceneAnchorContextIssue(spec:SceneAnchorSpec,scene:{id:string;version:number;location_id:string|null},location:{id:string;version:number;spots:readonly {id:string}[]}):string|null{
  if(scene.id!==spec.scene.id||scene.version!==spec.scene.version||location.id!==spec.location.id||location.version!==spec.location.version)return 'Scene anchor context must use its exact scene and location versions';
  if(scene.location_id!==location.id)return 'Scene anchor location must be the pinned scene location';
  const spots=new Set(location.spots.map(spot=>spot.id));
  return spots.has(spec.axis.fromSpotId)&&spots.has(spec.axis.toSpotId)?null:'Both axis endpoints must belong to the pinned location';
}

export function sceneViewRootIssue(view:{sceneOrientation?:SceneViewOrientation|undefined},root:{kind:string;production?:AnchorProduction|undefined}):string|null{
  return view.sceneOrientation&&(root.kind!=='set'||root.production?.kind!=='scene')?'An axis view requires a scene root with an explicit axis':null;
}

/** Anchor references retain neutral light; the scene lighting sentence is reserved for frame composition. */
export function anchorProductionDescription(root:{description:string;production?:AnchorProduction|undefined}):string{
  const spec=root.production;
  if(spec?.kind==='prop')return `${root.description}\n道具真实尺寸：${spec.physicalSize.value} ${spec.physicalSize.unit}；${spec.physicalSize.description}`;
  if(spec?.kind==='style')return `${root.description}\n锚点画风：${spec.anchorText}`;
  return root.description;
}

export function sceneOrientationDescription(spec:SceneAnchorSpec,orientation:SceneViewOrientation,location:{spots:readonly {id:string;label:string}[]}):string{
  const from=location.spots.find(spot=>spot.id===spec.axis.fromSpotId),to=location.spots.find(spot=>spot.id===spec.axis.toSpotId);
  if(!from||!to)throw new Error('Scene orientation endpoints are absent from the exact pinned location');
  const direction=orientation==='forward'?`正打：从「${from.label}」一侧朝「${to.label}」取景。`:orientation==='reverse'?`反打：从「${to.label}」一侧朝「${from.label}」取景。`:`站位全景：同时展示「${from.label}」与「${to.label}」及两端的空间关系。`;
  return `固定轴线：${spec.axis.description}\n${direction}\n保持同一根场景的空间结构；这是明确的视图意图，未推算机位坐标或越轴结果。`;
}
