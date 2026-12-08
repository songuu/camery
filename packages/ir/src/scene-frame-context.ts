import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {NativeAnchorSchema,NativeAnchorViewSchema,StoryboardPackageV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {AnchorNativePreparationError} from './anchor-native-prepare.js';
import {AnchorRetainedSourcesSchema,anchorSourceKey,type AnchorSourceHistoryRecord} from './anchor-native-retention.js';
import {createAnchorNativeSources} from './anchor-native-sources.js';
import {sceneOrientationDescription,anchorProductionDescription,anchorProductionKindIssue} from './anchor-production.js';

const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Pin=z.strictObject({id:StableId,version:Revision});
const Text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const SCENE_FRAME_COMMAND_BYTES=262_144;
export const SCENE_FRAME_CONTEXT_BYTES=983_040;
export const SceneFrameContextCommandSchema=z.strictObject({expectedProjectId:StableId,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,
  target:Pin.extend({kind:z.enum(['root','view'])}),style:Pin.nullable(),props:z.array(Pin).max(16),retainedSources:AnchorRetainedSourcesSchema.optional()
}).refine(value=>new Set(value.props.map(pin=>pin.id)).size===value.props.length,{message:'Each prop root may occur only once'})
  .refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=SCENE_FRAME_COMMAND_BYTES,{message:'Complete frame context command exceeds its byte budget'});
export type SceneFrameContextCommand=z.infer<typeof SceneFrameContextCommandSchema>;
export const SceneFrameContextSchema=z.strictObject({contractVersion:z.literal(1),projectKey:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),
  source:z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:Revision,writeVersion:Revision,readSet:z.array(Pin).max(128),retainedSources:AnchorRetainedSourcesSchema}),
  target:SceneFrameContextCommandSchema.shape.target,sceneRoot:NativeAnchorSchema,sceneView:NativeAnchorViewSchema.nullable(),styleRoot:NativeAnchorSchema.nullable(),propRoots:z.array(NativeAnchorSchema).max(16),
  scene:Pin.extend({title:Text(262_144)}),location:Pin.extend({name:Text(262_144)}),
  axis:z.strictObject({description:Text(1000),from:z.strictObject({id:StableId,label:Text(262_144)}),to:z.strictObject({id:StableId,label:Text(262_144)})}),
  sections:z.strictObject({appearance:Text(400_000),camera:Text(600_000).optional(),dramaticLighting:Text(1000),style:Text(20_000).optional()}),
  meaning:z.literal('composition_context_only'),mediaProof:z.literal('not_loaded'),generationState:z.literal('not_requested'),budgetState:z.literal('not_reserved'),nativeState:z.literal('not_changed')
});
export type SceneFrameContext=z.infer<typeof SceneFrameContextSchema>;
function fail(code:AnchorNativePreparationError['code'],context:string):never{throw new AnchorNativePreparationError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
export function composeSceneFrameSections(root:Pick<SceneFrameContext['sceneRoot'],'description'|'production'>,view:Pick<NonNullable<SceneFrameContext['sceneView']>,'sceneOrientation'|'view'>|null,style:Pick<SceneFrameContext['sceneRoot'],'description'|'production'>|null,props:readonly Pick<SceneFrameContext['sceneRoot'],'label'|'description'|'production'>[],location:{spots:readonly {id:string;label:string}[]}):SceneFrameContext['sections']{
  const spec=root.production;if(spec?.kind!=='scene')fail('INVALID_INPUT','frame composition requires structured scene fields');
  const sections:SceneFrameContext['sections']={appearance:[root.description,...props.map(prop=>`道具「${prop.label}」：\n${anchorProductionDescription(prop)}`)].join('\n\n'),dramaticLighting:spec.lightingSentence};
  if(view)sections.camera=[...(view.sceneOrientation?[sceneOrientationDescription(spec,view.sceneOrientation,location)]:[]),view.view].join('\n');
  // The two style layers intentionally consume different sentences from the same exact root version.
  if(style)sections.style=style.production?.kind==='style'?`${style.description}\n画面画风：${style.production.frameText}`:style.description;
  return sections;
}

/** Client response binding, not independent native-history or media evidence. */
export function sceneFrameContextMatches(command:SceneFrameContextCommand,value:SceneFrameContext):boolean{
  const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
  const spec=value.sceneRoot.production;
  if([value.sceneRoot,...(value.styleRoot?[value.styleRoot]:[]),...value.propRoots].some(root=>anchorProductionKindIssue(root)!==null)||new Set(value.source.readSet.map(pin=>pin.id)).size!==value.source.readSet.length)return false;
  if(value.source.projectId!==command.expectedProjectId||value.source.snapshotRevision!==command.expectedSnapshotRevision||value.source.writeVersion!==command.expectedWriteVersion||value.target.kind!==command.target.kind||!same(value.target,command.target)||value.sceneRoot.kind!=='set'||spec?.kind!=='scene')return false;
  if(command.target.kind==='root'?value.sceneView!==null||!same(value.sceneRoot,command.target):!value.sceneView||!same(value.sceneView,command.target)||!same(value.sceneView.root,value.sceneRoot))return false;
  if(command.style?value.styleRoot?.kind!=='style'||!same(command.style,value.styleRoot):value.styleRoot!==null)return false;
  if(value.propRoots.length!==command.props.length||value.propRoots.some((root,index)=>root.kind!=='prop'||!same(root,command.props[index]!)))return false;
  if(!same(value.scene,spec.scene)||!same(value.location,spec.location)||value.axis.description!==spec.axis.description||value.axis.from.id!==spec.axis.fromSpotId||value.axis.to.id!==spec.axis.toSpotId||JSON.stringify(value.source.retainedSources)!==JSON.stringify(command.retainedSources??[]))return false;
  const sections=composeSceneFrameSections(value.sceneRoot,value.sceneView,value.styleRoot,value.propRoots,{spots:[value.axis.from,value.axis.to]});
  return sections.appearance===value.sections.appearance&&sections.camera===value.sections.camera&&sections.dramaticLighting===value.sections.dramaticLighting&&sections.style===value.sections.style;
}

/** Consumes actual native source declarations only. It does not compile a model recipe or load/generate media. */
export function prepareSceneFrameContext(input:{projectKey:string;head:unknown;writeVersion:number;command:unknown;history:readonly AnchorSourceHistoryRecord[]}):SceneFrameContext{
  const parsedHead=StoryboardPackageV09.safeParse(input.head),parsedCommand=SceneFrameContextCommandSchema.safeParse(input.command);
  if(!parsedHead.success||!parsedCommand.success)fail('INVALID_INPUT','complete native frame source and command');
  const head=parsedHead.data,command=parsedCommand.data;
  if(!Revision.safeParse(input.writeVersion).success||head.project.id!==command.expectedProjectId||head.revision.number!==command.expectedSnapshotRevision||input.writeVersion!==command.expectedWriteVersion||head.revision.status!=='adopted')fail('STALE_SOURCE','adopted frame context dual versions');
  if(!validateAnchorNativePackage(head).valid)fail('INVALID_GRAPH','native frame source graph');
  const readSet=new Map<string,{id:string;version:number}>(),retainedSources=command.retainedSources??[],retained=new Set(retainedSources.map(value=>anchorSourceKey(value.pin)));
  const sources=createAnchorNativeSources({head,history:input.history,retainedSources,onCurrent:pin=>readSet.set(pin.id,pin),fail});
  const sceneView=command.target.kind==='view'?sources.view(command.target):null;
  const inherited=sceneView?retained.has(anchorSourceKey({collection:'anchor_views',id:sceneView.id,version:sceneView.version})):false;
  const sceneRoot=sources.root(sceneView?.root??command.target,inherited),spec=sceneRoot.production;
  if(sceneRoot.kind!=='set'||spec?.kind!=='scene')fail('INVALID_INPUT','frame composition requires a structured scene root');
  const keepScene=inherited||retained.has(anchorSourceKey({collection:'anchors',id:sceneRoot.id,version:sceneRoot.version})),context=sources.scene(spec,keepScene);
  const styleRoot=command.style?sources.root(command.style):null;if(styleRoot&&styleRoot.kind!=='style')fail('INVALID_INPUT','frame style source must be a native style root');
  const propRoots=command.props.map(pin=>sources.root(pin));if(propRoots.some(root=>root.kind!=='prop'))fail('INVALID_INPUT','frame prop sources must be native prop roots');
  sources.assertUsed();
  const from=context.location.spots.find(spot=>spot.id===spec.axis.fromSpotId),to=context.location.spots.find(spot=>spot.id===spec.axis.toSpotId);
  if(!from||!to)fail('INVALID_GRAPH','exact frame context axis endpoints');
  const sections=composeSceneFrameSections(sceneRoot,sceneView,styleRoot,propRoots,context.location);
  const result=SceneFrameContextSchema.safeParse({contractVersion:1,projectKey:input.projectKey,source:{projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:input.writeVersion,readSet:[...readSet.values()].toSorted((a,b)=>a.id.localeCompare(b.id)),retainedSources},target:command.target,sceneRoot,sceneView,styleRoot,propRoots,
    scene:{id:context.scene.id,version:context.scene.version,title:context.scene.title},location:{id:context.location.id,version:context.location.version,name:context.location.name},axis:{description:spec.axis.description,from,to},sections,
    meaning:'composition_context_only',mediaProof:'not_loaded',generationState:'not_requested',budgetState:'not_reserved',nativeState:'not_changed'});
  if(!result.success)fail('INPUT_LIMIT','complete frame context text and response shape');
  if(new TextEncoder().encode(JSON.stringify(result.data)).byteLength>SCENE_FRAME_CONTEXT_BYTES-2048)fail('INPUT_LIMIT','complete frame context response byte budget');
  freeze(result.data);return result.data;
}
