import {z} from 'zod';
import {StoryboardPackageV09,NativeShotSchema} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {BlockingPlanSchema,BlockingPlanError} from './blocking-plan.js';
import {DirectorPlanSchema,DirectorPlanHashSchema} from './director-plan.js';
import {SceneAnchorSpecSchema,StyleAnchorSpecSchema,PropAnchorSpecSchema,SceneViewOrientationSchema,sceneOrientationDescription} from './anchor-production.js';
import {AnchorAssetSchema} from './anchors.js';
import {collectBlockingSource,blockingSourceMatches} from './blocking-source.js';
import {eligibleShotSceneViews,assertShotBlockingSource} from './shot-blocking-source.js';
import {composeSceneFrameSections} from './scene-frame-context.js';
import {SHOT_BLOCKING_SHOT_BYTES} from './shot-blocking-context.js';
import {cameraSceneOrientation} from './camera-scene-orientation.js';

export const SHOT_FRAME_QUERY_BYTES=16_384,SHOT_FRAME_CONTEXT_BYTES=2_097_152;
const Pin=BlockingPlanSchema.shape.basedOn.shape.scene,Revision=Pin.shape.version,Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Text=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const identity={id:Pin.shape.id,version:Revision},rootText={...identity,label:Text(256),description:Text(16384)};
export const ShotFrameQuerySchema=z.strictObject({expectedProjectId:Pin.shape.id,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,shot:Pin,style:Pin.nullable(),props:z.array(Pin).max(16)})
  .refine(value=>new Set(value.props.map(row=>row.id)).size===value.props.length,{message:'Each explicit text prop may occur once'});
export type ShotFrameQuery=z.infer<typeof ShotFrameQuerySchema>;
const SceneText=z.strictObject({...rootText,kind:z.literal('set'),production:SceneAnchorSpecSchema});
const StyleText=z.strictObject({...rootText,kind:z.literal('style'),production:StyleAnchorSpecSchema.optional()});
const PropText=z.strictObject({...rootText,kind:z.literal('prop'),production:PropAnchorSpecSchema.optional()});
const ViewText=z.strictObject({...identity,label:Text(256),root:Pin,view:Text(256),sceneOrientation:SceneViewOrientationSchema});
const AxisLabel=z.strictObject({id:Pin.shape.id,label:Text(262144)});
const Image=z.strictObject({role:z.literal('scene'),view:Pin,asset:AnchorAssetSchema.refine(value=>value.mediaType==='image')});
export const ShotFrameContextBodySchema=z.strictObject({contractVersion:z.literal(1),projectKey:Id,source:z.strictObject({projectId:Pin.shape.id,packageId:Pin.shape.id,snapshotRevision:Revision,writeVersion:Revision,packageDigest:DirectorPlanHashSchema,readSet:z.array(Pin).min(7).max(1820)}).refine(value=>new Set(value.readSet.map(row=>row.id)).size===value.readSet.length,{message:'Unique complete shot frame read set'}),
  shot:NativeShotSchema.refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=SHOT_BLOCKING_SHOT_BYTES),plan:BlockingPlanSchema,director:DirectorPlanSchema,
  sceneRoot:SceneText,sceneView:ViewText.nullable(),location:Pin.extend({name:Text(262144)}),axis:z.strictObject({from:AxisLabel,to:AxisLabel}),styleRoot:StyleText.nullable(),propRoots:z.array(PropText).max(16),orientation:SceneViewOrientationSchema.nullable(),
  sections:z.strictObject({appearance:Text(400000),camera:Text(600000).nullable(),dramaticLighting:Text(1000),style:Text(20000).nullable()}),imageInputs:z.array(Image).max(1),
  imageInputPolicy:z.literal('explicit_scene_inputs_only'),meaning:z.literal('adopted_shot_frame_context_only'),mediaProof:z.literal('not_loaded'),generationState:z.literal('not_requested'),budgetState:z.literal('not_reserved'),nativeState:z.literal('not_changed')});
export const ShotFrameContextSchema=ShotFrameContextBodySchema.extend({digest:DirectorPlanHashSchema});
export type ShotFrameContext=z.infer<typeof ShotFrameContextSchema>;
const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
function fail(code:BlockingPlanError['code'],context:string):never{throw new BlockingPlanError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
function sections(value:Pick<ShotFrameContext,'sceneRoot'|'sceneView'|'styleRoot'|'propRoots'|'location'|'axis'|'orientation'>):ShotFrameContext['sections']{
  const location={spots:[value.axis.from,value.axis.to]},base=composeSceneFrameSections(value.sceneRoot,value.sceneView,value.styleRoot,value.propRoots,location);
  return {appearance:base.appearance,camera:base.camera??(value.orientation?sceneOrientationDescription(value.sceneRoot.production,value.orientation,location):null),dramaticLighting:base.dramaticLighting,style:base.style??null};
}
/** Consume an actual adopted binding; stale layout/view sources fail rather than substituting new material. */
export function prepareShotFrameContext(input:{projectKey:string;head:unknown;writeVersion:number;packageDigest:string;query:unknown}){
  const parsed=StoryboardPackageV09.safeParse(input.head),query=ShotFrameQuerySchema.safeParse(input.query);if(!parsed.success||!query.success)fail('INVALID_INPUT','adopted shot frame source and query');const head=parsed.data,q=query.data;
  if(head.revision.status!=='adopted'||head.project.id!==q.expectedProjectId||head.revision.number!==q.expectedSnapshotRevision||input.writeVersion!==q.expectedWriteVersion)fail('CONFLICT','adopted shot frame dual versions');if(!validateAnchorNativePackage(head).valid)fail('INVALID_GRAPH','adopted shot frame native graph');
  const shot=head.shots.find(row=>row.id===q.shot.id);if(!shot)fail('NOT_FOUND','actual adopted frame shot');if(!same(shot,q.shot))fail('CONFLICT','exact adopted frame shot version');if(new TextEncoder().encode(JSON.stringify(shot)).byteLength>SHOT_BLOCKING_SHOT_BYTES)fail('INPUT_LIMIT','complete adopted frame shot');
  const binding=shot.blocking;if(!binding||!shot.camera_placement_id)fail('CONFLICT','shot needs an explicitly adopted layout/camera binding');const plan=head.blocking_plans?.find(row=>row.id===binding.plan.id);if(!plan||!same(plan,binding.plan))fail('CONFLICT','pinned adopted layout is no longer the active version');
  const facts=collectBlockingSource(head,plan.basedOn);if(!blockingSourceMatches(plan,facts))fail('CONFLICT','adopted layout source membership changed');assertShotBlockingSource(shot,plan,facts);const eligible=eligibleShotSceneViews(plan,facts,shot.camera_placement_id),reference=binding.reference;
  const view=reference.kind==='none'?null:facts.views.find(row=>same(row,reference.view));if(reference.kind!=='none'&&!view)fail('CONFLICT','exact adopted reference view');
  const textRoot=(id:string,version:number,kind:'style'|'prop')=>{const row=head.anchors.find(value=>value.id===id);if(!row)fail('NOT_FOUND','explicit frame text root '+id);if(row.version!==version||row.kind!==kind)fail('CONFLICT','exact explicit frame text root '+id);return row;};
  const style=q.style?textRoot(q.style.id,q.style.version,'style'):null,props=q.props.map(pin=>textRoot(pin.id,pin.version,'prop')),spec=facts.sceneRoot.production;if(spec?.kind!=='scene')fail('INVALID_GRAPH','adopted scene production source');
  const from=facts.location.spots.find(row=>row.id===spec.axis.fromSpotId),to=facts.location.spots.find(row=>row.id===spec.axis.toSpotId);if(!from||!to)fail('INVALID_GRAPH','actual adopted axis labels');
  const project=(row:{id:string;version:number;kind:string;label:string;description:string;production?:unknown})=>({id:row.id,version:row.version,kind:row.kind,label:row.label,description:row.description,...(row.production?{production:row.production}:{})});
  const body={contractVersion:1,projectKey:input.projectKey,source:{projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:input.writeVersion,packageDigest:input.packageDigest,readSet:[...facts.readSet,{id:plan.id,version:plan.version},{id:shot.id,version:shot.version},...(style?[{id:style.id,version:style.version}]:[]),...props.map(({id,version})=>({id,version}))].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)},shot,plan,director:facts.director,sceneRoot:project(facts.sceneRoot),sceneView:view?{id:view.id,version:view.version,label:view.label,root:{id:view.root.id,version:view.root.version},view:view.view,sceneOrientation:view.sceneOrientation}:null,location:{id:facts.location.id,version:facts.location.version,name:facts.location.name},axis:{from,to},styleRoot:style?project(style):null,propRoots:props.map(project),orientation:eligible.orientation,
    sections:{appearance:'',camera:null,dramaticLighting:'',style:null},imageInputs:reference.kind==='none'?[]:[{role:'scene',view:reference.view,asset:reference.asset}],imageInputPolicy:'explicit_scene_inputs_only',meaning:'adopted_shot_frame_context_only',mediaProof:'not_loaded',generationState:'not_requested',budgetState:'not_reserved',nativeState:'not_changed'};
  const metadata=ShotFrameContextBodySchema.safeParse(body);if(!metadata.success)fail('INPUT_LIMIT','complete shot frame metadata budget');const result=ShotFrameContextBodySchema.safeParse({...metadata.data,sections:sections(metadata.data)});if(!result.success)fail('INPUT_LIMIT','complete shot frame text sections');if(new TextEncoder().encode(JSON.stringify(result.data)).byteLength>SHOT_FRAME_CONTEXT_BYTES-2048)fail('INPUT_LIMIT','complete shot frame response');freeze(result.data);return result.data;
}
/** Public wire/source declaration binding. Actual immutable native history remains host-owned. */
export function shotFrameContextMatches(query:ShotFrameQuery,value:ShotFrameContext):boolean{
  const s=value.source,b=value.plan.basedOn,binding=value.shot.blocking,ref=binding?.reference,root=value.sceneRoot.production;
  if(s.projectId!==query.expectedProjectId||s.snapshotRevision!==query.expectedSnapshotRevision||s.writeVersion!==query.expectedWriteVersion||!same(value.shot,query.shot)||!binding||!same(binding.plan,value.plan)||value.shot.scene_id!==b.scene.id||!value.plan.layout.cameras.some(row=>row.id===value.shot.camera_placement_id)||b.projectId!==s.projectId||b.packageId!==s.packageId||b.snapshotRevision>s.snapshotRevision||!same(b.sceneRoot,value.sceneRoot)||!same(b.location,value.location)||!same(b.director,value.director)||!same(root.scene,b.scene)||!same(root.location,b.location)||root.axis.fromSpotId!==value.axis.from.id||root.axis.toSpotId!==value.axis.to.id)return false;
  if(query.style?value.styleRoot===null||!same(query.style,value.styleRoot):value.styleRoot!==null)return false;if(query.props.length!==value.propRoots.length||value.propRoots.some((row,index)=>!same(row,query.props[index]!)))return false;
  const d=value.director.basedOn,sourcePins=new Map(b.readSet.map(row=>[row.id,row.version]));if(d.projectId!==s.projectId||d.packageId!==s.packageId||d.snapshotRevision>b.snapshotRevision||!same(d.scene,b.scene)||!same(d.episode,b.episode)||d.readSet.some(row=>sourcePins.get(row.id)!==row.version))return false;
  if(value.plan.layout.performers.some(row=>sourcePins.get(row.character.id)!==row.character.version))return false;
  const camera=value.plan.layout.cameras.find(row=>row.id===value.shot.camera_placement_id);try{if(!camera||cameraSceneOrientation(value.plan.layout.axis,camera).orientation!==value.orientation)return false;}catch{return false;}
  if(ref?.kind==='none'){if(value.sceneView!==null||value.imageInputs.length!==0)return false;}else{if(!ref||!value.sceneView||!same(ref.view,value.sceneView)||!same(value.sceneView.root,value.sceneRoot)||value.sceneView.sceneOrientation!==value.orientation||value.imageInputs.length!==1||sourcePins.get(ref.view.id)!==ref.view.version||sourcePins.get(ref.asset.assetId)!==ref.asset.assetVersion)return false;const image=value.imageInputs[0]!;if(!same(image.view,ref.view)||JSON.stringify(image.asset)!==JSON.stringify(ref.asset))return false;}
  const expected=[...b.readSet,{id:value.plan.id,version:value.plan.version},{id:value.shot.id,version:value.shot.version},...(value.styleRoot?[value.styleRoot]:[]),...value.propRoots],pins=new Map(expected.map(row=>[row.id,row.version]));if(pins.size!==expected.length||s.readSet.length!==pins.size||s.readSet.some(row=>pins.get(row.id)!==row.version))return false;
  try{return JSON.stringify(sections(value))===JSON.stringify(value.sections);}catch{return false;}
}
