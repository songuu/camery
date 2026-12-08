import {z} from 'zod';
import {StableId,RevisionRef,Segment,DialogueLine} from './legacy/v05-schema.js';
import {NativeShotSchema,StoryboardPackageV09} from './anchor-native-schema.js';
import {NativeShotTakeSchema} from './shot-take.js';
import {ModeDefinition,ModePinSchema,ModeSlotNameSchema,ModeResolutionSchema} from './model-mode.js';

export const MODEL_SHOOTABILITY_RULE_VERSION='model-shootability-v1' as const;
export const MODEL_SHOOTABILITY_QUERY_BYTES=16384,MODEL_SHOOTABILITY_SOURCE_BYTES=2097152,MODEL_SHOOTABILITY_REPORT_BYTES=3145728;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export const ModeCapabilitySnapshotSchema=z.strictObject({pin:ModePinSchema,kind:ModeDefinition.shape.kind,capabilities:ModeDefinition.shape.capabilities,layers:z.array(z.enum(['anchor','keyframe','video','text','speech'])).max(5)})
  .refine(value=>Object.values(value.capabilities).every(row=>row.modeVersion===value.pin.version)&&new Set(value.layers).size===value.layers.length,{message:'Exact installed mode release capabilities'});
export type ModeCapabilitySnapshot=z.infer<typeof ModeCapabilitySnapshotSchema>;
export const ModeCapabilityCatalogSchema=z.strictObject({contractVersion:z.literal(1),projectKey:Key,available:z.boolean(),deploymentDigest:Hash.nullable(),entries:z.array(z.strictObject({label:z.string().min(1).max(256),description:z.string().max(2000),mode:ModeCapabilitySnapshotSchema})).max(32),meaning:z.literal('installed_capability_declarations_only'),connectionState:z.literal('not_probed')}).refine(value=>value.available?value.deploymentDigest!==null:value.deploymentDigest===null&&value.entries.length===0);
export type ModeCapabilityCatalog=z.infer<typeof ModeCapabilityCatalogSchema>;
const Input=z.strictObject({role:z.enum(['reference','first_frame','last_frame']),slot:ModeSlotNameSchema,asset:RevisionRef});
export const ModelShootabilityQuerySchema=z.strictObject({expectedProjectId:StableId,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,expectedModeCatalogDigest:Hash,shot:RevisionRef,segment:RevisionRef.nullable(),mode:ModePinSchema,layer:z.enum(['keyframe','video']),resolution:ModeResolutionSchema.nullable(),inputs:z.array(Input).max(64),nativeAudio:z.boolean(),lipsync:z.boolean()})
  .refine(value=>value.inputs.filter(row=>row.role==='first_frame').length<=1&&value.inputs.filter(row=>row.role==='last_frame').length<=1&&new Set(value.inputs.map(row=>JSON.stringify(row))).size===value.inputs.length,{message:'Explicit ordered inputs, at most one first/last frame'})
  .refine(value=>value.layer==='video'||value.segment===null&&!value.nativeAudio&&!value.lipsync&&value.inputs.every(row=>row.role==='reference'),{message:'Keyframe assessment has no video generation segment, audio, lipsync or first/last roles'});
export type ModelShootabilityQuery=z.infer<typeof ModelShootabilityQuerySchema>;
export const ModelInputDeclarationSchema=z.strictObject({id:StableId,version:Revision,currentVersion:Revision.nullable(),mediaType:z.enum(['image','video','audio']),status:z.enum(['ready','planned','missing']),sha256:Hash.nullable(),measuredSeconds:z.number().positive().nullable()}).refine(value=>(value.status==='ready')===(value.sha256!==null),{message:'Ready metadata has an exact declared hash'});
export const ModelShootabilitySourceSchema=z.strictObject({projectKey:Key,projectId:StableId,packageId:StableId,snapshotRevision:Revision,writeVersion:Revision,packageDigest:Hash,
  shot:RevisionRef,segment:Segment.nullable(),rendition:StoryboardPackageV09.shape.renditions.element,
  shots:z.array(NativeShotSchema).min(1).max(128),takes:z.array(NativeShotTakeSchema).max(512),lines:z.array(DialogueLine).max(1024),inputAssets:z.array(ModelInputDeclarationSchema).max(64),
  readSet:z.array(RevisionRef).min(2).max(2200),association:z.enum(['exact_take','unbound','no_segment'])})
  .refine(value=>new Set(value.readSet.map(row=>row.id+'/'+row.version)).size===value.readSet.length,{message:'Unique exact consumed source pins'});
export type ModelShootabilitySource=z.infer<typeof ModelShootabilitySourceSchema>;
export const ModelShootabilityIssueSchema=z.strictObject({id:z.string().min(1).max(200),code:z.string().min(1).max(100),severity:z.enum(['block','unknown','warn']),capability:z.enum(['durationSeconds','maxReferenceImages','firstFrame','lastFrame','nativeAudio','lipsync','aspectRatios','resolutions','inputSlots']).nullable(),object:z.strictObject({collection:z.enum(['shots','segments','assets']),id:StableId,version:Revision}),path:z.string().min(1).max(256),quote:z.strictObject({start:z.int().nonnegative(),end:z.int().nonnegative(),text:z.string().min(1).max(128)}).nullable(),problem:z.string().min(1).max(1000),audienceImpact:z.string().min(1).max(1000),suggestion:z.string().min(1).max(1000)});
export type ModelShootabilityIssue=z.infer<typeof ModelShootabilityIssueSchema>;
export const ModelShootabilityReportBodySchema=z.strictObject({contractVersion:z.literal(1),ruleVersion:z.literal(MODEL_SHOOTABILITY_RULE_VERSION),query:ModelShootabilityQuerySchema,source:ModelShootabilitySourceSchema,mode:ModeCapabilitySnapshotSchema,modeCatalogDigest:Hash,issues:z.array(ModelShootabilityIssueSchema).max(1024),verdict:z.enum(['blocked','needs_review','no_known_blocker']),mediaProof:z.literal('not_loaded'),generationState:z.literal('not_requested'),budgetState:z.literal('not_reserved'),nativeState:z.literal('not_changed'),qualityProof:z.literal('not_evaluated')});
export const ModelShootabilityReportSchema=ModelShootabilityReportBodySchema.extend({digest:Hash});
export type ModelShootabilityReport=z.infer<typeof ModelShootabilityReportSchema>;
const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
export function modelShootabilitySourceMatches(query:ModelShootabilityQuery,source:ModelShootabilitySource,mode:ModeCapabilitySnapshot):boolean{
  if(source.projectId!==query.expectedProjectId||source.snapshotRevision!==query.expectedSnapshotRevision||source.writeVersion!==query.expectedWriteVersion||!same(source.shot,query.shot)||mode.pin.id!==query.mode.id||mode.pin.version!==query.mode.version||mode.pin.digest!==query.mode.digest||source.shots.filter(row=>same(row,query.shot)).length!==1||source.shots.some(row=>row.rendition_id!==source.rendition.id)||source.inputAssets.length!==query.inputs.length||source.inputAssets.some((row,index)=>!same(row,query.inputs[index]!.asset)))return false;
  if(query.segment?source.segment===null||!same(source.segment,query.segment):source.segment!==null)return false;
  const selected=source.shots.find(row=>same(row,query.shot))!,segment=source.segment;if(segment&&segment.rendition_id!==selected.rendition_id)return false;
  const shots=new Map(source.shots.map(row=>[row.id,row])),beats=new Set(source.shots.flatMap(row=>row.beat_refs));if(shots.size!==source.shots.length||new Set(source.takes.map(row=>row.id)).size!==source.takes.length||new Set(source.lines.map(row=>row.id)).size!==source.lines.length||source.takes.some(row=>row.status==='rejected'||!segment||!same(row.segment_revision_id,segment)||!shots.has(row.shot_id))||source.lines.some(row=>!beats.has(row.beat_id)))return false;
  const association=segment?source.takes.some(row=>row.shot_id===selected.id)?'exact_take':'unbound':'no_segment';if(source.association!==association||!segment&&source.shots.length!==1||source.shots.some(row=>row.id!==selected.id&&!source.takes.some(take=>take.shot_id===row.id)))return false;
  const consumed=[...source.shots,...source.takes,...source.lines,source.rendition,...(segment?[segment]:[]),...source.inputAssets],expected=new Set(consumed.map(row=>row.id+'/'+row.version));return expected.size===source.readSet.length&&source.readSet.every(row=>expected.has(row.id+'/'+row.version));
}
/** Complete public declaration binding. It does not independently prove native history, installed registry digest or rule recall. */
export function modelShootabilityReportMatches(query:ModelShootabilityQuery,value:ModelShootabilityReport):boolean{
  if(JSON.stringify(query)!==JSON.stringify(value.query)||value.modeCatalogDigest!==query.expectedModeCatalogDigest||!modelShootabilitySourceMatches(query,value.source,value.mode)||new Set(value.issues.map(row=>row.id)).size!==value.issues.length)return false;
  const verdict=value.issues.some(row=>row.severity==='block')?'blocked':value.issues.length?'needs_review':'no_known_blocker';if(value.verdict!==verdict)return false;
  return value.issues.every(issue=>{
    const object=issue.object.collection==='shots'?value.source.shots.find(row=>same(row,issue.object)):issue.object.collection==='segments'?value.source.segment&&same(value.source.segment,issue.object)?value.source.segment:null:value.source.inputAssets.find(row=>same(row,issue.object));if(!object)return false;
    if(issue.quote){if(issue.object.collection!=='shots'||issue.path!=='/action')return false;const shot=value.source.shots.find(row=>same(row,issue.object))!,quote=issue.quote;if(quote.start>=quote.end||quote.end>shot.action.length||shot.action.slice(quote.start,quote.end)!==quote.text)return false;}return true;
  });
}
