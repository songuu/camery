import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';
import {StoryboardPackageV09,NativeShotSchema} from './anchor-native-schema.js';
import {add,compare,compareKeys,rational,seconds,toSeconds,TimelineError,type Rational} from '@camery/timeline';
import {jsonEqual} from './storyboard-native-match.js';
import {RhythmPlanSchema,rhythmPlanSourceMatches} from './rhythm-plan.js';

export const RHYTHM_QUERY_BYTES=4096,RHYTHM_SOURCE_BYTES=2097152,RHYTHM_REPORT_BYTES=4194304;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const RhythmQuerySchema=z.strictObject({expectedProjectId:StableId,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,episode:RevisionRef,rendition:RevisionRef,timing:z.enum(['planned','measured_if_available'])});
export type RhythmQuery=z.infer<typeof RhythmQuerySchema>;
export const RhythmSourceSchema=z.strictObject({projectKey:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),projectId:StableId,packageId:StableId,snapshotRevision:Revision,writeVersion:Revision,packageDigest:Hash,
  episode:StoryboardPackageV09.shape.episodes.element,rendition:StoryboardPackageV09.shape.renditions.element.refine(row=>row.kind==='video'),
  scenes:z.array(StoryboardPackageV09.shape.scenes.element).max(2000),shots:z.array(NativeShotSchema).max(5000),
  outlinePlans:z.array(StoryboardPackageV09.shape.outline_episode_plans.element).max(64),plotUnits:z.array(StoryboardPackageV09.shape.outline_plot_units.element).max(512),
  readSet:z.array(RevisionRef).max(7580),plans:z.array(RhythmPlanSchema).max(1).optional()
});
export type RhythmSource=z.infer<typeof RhythmSourceSchema>;
const ExactTime=z.strictObject({numerator:z.string().max(1024).regex(/^(?:0|[1-9]\d*)$(?![\s\S])/),denominator:z.string().max(1024).regex(/^[1-9]\d*$(?![\s\S])/)});
export const RhythmSpanSchema=z.strictObject({shot:RevisionRef,scene:RevisionRef,order:z.int().nonnegative(),start:ExactTime,end:ExactTime,duration:ExactTime,startSecond:z.number().nonnegative(),endSecond:z.number().positive(),durationSecond:z.number().positive(),basis:z.enum(['planned','measured']),plannedSecond:z.number().positive(),declaredMeasuredSecond:z.number().positive().nullable()});
export type RhythmSpan=z.infer<typeof RhythmSpanSchema>;
export const RhythmMarkerSchema=z.strictObject({id:z.string().min(1).max(160),kind:z.enum(['opening_hook','stakes','cliffhanger','release_note']),text:z.string().min(1).max(1000),source:z.strictObject({collection:z.enum(['outline_episode_plans','outline_plot_units']),id:StableId,version:Revision}),beat:RevisionRef.nullable(),second:z.number().nonnegative().nullable(),position:z.enum(['outline_estimate','unpositioned']),outsideStrip:z.boolean(),episodeLinks:z.array(z.strictObject({declared:RevisionRef,current:RevisionRef,state:z.enum(['exact','stale'])})).min(1).max(100)});
export const FormalRhythmMarkerSchema=z.strictObject({plan:RevisionRef,key:z.string().max(128),shot:RevisionRef,offset:z.number().nonnegative(),text:z.string().min(1).max(1000),binding:z.enum(['exact_source','stale_source','timing_mismatch']),second:z.number().nonnegative().nullable()});
export const RhythmReportBodySchema=z.strictObject({contractVersion:z.literal(1),ruleVersion:z.literal('rhythm-strip-v1'),query:RhythmQuerySchema,source:RhythmSourceSchema,spans:z.array(RhythmSpanSchema).max(5000),markers:z.array(RhythmMarkerSchema).max(704),formalMarkers:z.array(FormalRhythmMarkerSchema).max(128).optional(),total:ExactTime,totalSecond:z.number().nonnegative(),plannedTotal:ExactTime,plannedTotalSecond:z.number().nonnegative(),measuredCount:z.int().nonnegative(),plannedCount:z.int().nonnegative(),emptyScenes:z.array(RevisionRef).max(2000),meaning:z.literal('declared_shot_rhythm_only'),mediaProof:z.literal('not_loaded'),nativeState:z.literal('not_changed')});
export const RhythmReportSchema=RhythmReportBodySchema.extend({digest:Hash});
export type RhythmReport=z.infer<typeof RhythmReportSchema>;
export class RhythmError extends Error{override readonly name='RhythmError';constructor(readonly code:'CONFLICT'|'INVALID_INPUT'|'INPUT_LIMIT',readonly context:string){super(`${code}: ${context}`);}}
const pin=(row:{id:string;version:number})=>({id:row.id,version:row.version}),same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
const wire=(value:Rational)=>({numerator:value.numerator.toString(),denominator:value.denominator.toString()});

/** Projection over one complete adopted source; generation segments and handles are not editing durations. */
function project(query:RhythmQuery,source:RhythmSource):z.infer<typeof RhythmReportBodySchema>{
  const q=RhythmQuerySchema.parse(query),s=RhythmSourceSchema.parse(source);
  if(s.projectId!==q.expectedProjectId||s.snapshotRevision!==q.expectedSnapshotRevision||s.writeVersion!==q.expectedWriteVersion||!same(s.episode,q.episode)||!same(s.rendition,q.rendition))throw new RhythmError('CONFLICT','original episode / rendition / dual versions');
  const sceneMap=new Map(s.scenes.map(row=>[row.id,row])),shotIds=new Set(s.shots.map(row=>row.id)),plans=new Map(s.outlinePlans.map(row=>[row.id,row]));
  if(sceneMap.size!==s.scenes.length||shotIds.size!==s.shots.length||plans.size!==s.outlinePlans.length||s.scenes.some(row=>row.episode_id!==s.episode.id)||s.shots.some(row=>row.rendition_id!==s.rendition.id||!sceneMap.has(row.scene_id))||s.outlinePlans.some(row=>row.episode_id!==s.episode.id)||new Set(s.plotUnits.map(row=>row.id)).size!==s.plotUnits.length||s.plotUnits.some(row=>!row.episodes.some(ref=>plans.has(ref.id))))throw new RhythmError('INVALID_INPUT','complete unique episode membership');
  const uniqueOrder=(rows:Array<{order_key:string}>)=>new Set(rows.map(row=>row.order_key)).size===rows.length;
  if(!uniqueOrder(s.scenes)||s.scenes.some(scene=>!uniqueOrder(s.shots.filter(row=>row.scene_id===scene.id))))throw new RhythmError('INVALID_INPUT','ambiguous scene / shot order');
  if(s.plans?.some(plan=>plan.basedOn.projectId!==s.projectId||plan.basedOn.packageId!==s.packageId||plan.basedOn.episode.id!==s.episode.id||plan.basedOn.rendition.id!==s.rendition.id||plan.basedOn.snapshotRevision>s.snapshotRevision))throw new RhythmError('INVALID_INPUT','formal rhythm plan scope');
  const consumed=[s.episode,s.rendition,...s.scenes,...s.shots,...s.outlinePlans,...s.plotUnits,...(s.plans??[])],readSet=new Set(consumed.map(row=>row.id+'/'+row.version));
  if(readSet.size!==consumed.length||s.readSet.length!==readSet.size||new Set(s.readSet.map(row=>row.id+'/'+row.version)).size!==readSet.size||s.readSet.some(row=>!readSet.has(row.id+'/'+row.version)))throw new RhythmError('INVALID_INPUT','complete exact source read set');
  const shots=s.shots.toSorted((a,b)=>compareKeys(sceneMap.get(a.scene_id)!.order_key,sceneMap.get(b.scene_id)!.order_key)||compareKeys(a.order_key,b.order_key));
  let total=rational(0n),plannedTotal=rational(0n),measuredCount=0;
  const spans=shots.map((shot,order)=>{const measured=q.timing==='measured_if_available'&&shot.duration.measured!==null,duration=seconds(measured?shot.duration.measured!:shot.duration.planned),start=total;total=add(total,duration);plannedTotal=add(plannedTotal,seconds(shot.duration.planned));if(measured)measuredCount++;
    return {shot:pin(shot),scene:pin(sceneMap.get(shot.scene_id)!),order,start:wire(start),end:wire(total),duration:wire(duration),startSecond:toSeconds(start),endSecond:toSeconds(total),durationSecond:toSeconds(duration),basis:measured?'measured' as const:'planned' as const,plannedSecond:shot.duration.planned,declaredMeasuredSecond:shot.duration.measured};});
  const markers:z.infer<typeof RhythmMarkerSchema>[]=[];
  // Outline beat IDs have no formal shot bridge. Preserve estimates and unpositioned notes without guessing one.
  for(const plan of s.outlinePlans.toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0))for(const kind of ['opening_hook','stakes','cliffhanger'] as const){const row=plan[kind],second='estimated_second' in row?row.estimated_second:null;markers.push({id:plan.id+':'+kind,kind,text:row.text,source:{collection:'outline_episode_plans',...pin(plan)},beat:row.beat,second,position:second===null?'unpositioned':'outline_estimate',outsideStrip:second!==null&&compare(seconds(second),total)>0,episodeLinks:[{declared:pin(plan),current:pin(plan),state:'exact'}]});}
  // A retained old pin remains visible as identity evidence, never as proof of the old plan's body or current membership.
  for(const unit of s.plotUnits.toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0))markers.push({id:unit.id+':release',kind:'release_note',text:unit.release,source:{collection:'outline_plot_units',...pin(unit)},beat:null,second:null,position:'unpositioned',outsideStrip:false,episodeLinks:unit.episodes.filter(ref=>plans.has(ref.id)).map(ref=>({declared:pin(ref),current:pin(plans.get(ref.id)!),state:same(ref,plans.get(ref.id)!)?'exact' as const:'stale' as const}))});
  const occupied=new Set(shots.map(row=>row.scene_id));
  const formalMarkers=s.plans?.flatMap(plan=>{const exact=rhythmPlanSourceMatches(plan,{episodes:[s.episode],renditions:[s.rendition],scenes:s.scenes,shots:s.shots}),binding=!exact?'stale_source' as const:plan.basedOn.timing!==q.timing?'timing_mismatch' as const:'exact_source' as const;return plan.markers.map(marker=>{const span=spans.find(row=>same(row.shot,marker.shot)),second=binding==='exact_source'&&span?toSeconds(add(rational(BigInt(span.start.numerator),BigInt(span.start.denominator)),seconds(marker.offset))):null;return {plan:pin(plan),...marker,binding,second};});});
  return RhythmReportBodySchema.parse({contractVersion:1,ruleVersion:'rhythm-strip-v1',query:q,source:s,spans,markers,...(formalMarkers!==undefined?{formalMarkers}:{}),total:wire(total),totalSecond:toSeconds(total),plannedTotal:wire(plannedTotal),plannedTotalSecond:toSeconds(plannedTotal),measuredCount,plannedCount:shots.length-measuredCount,emptyScenes:s.scenes.filter(row=>!occupied.has(row.id)).toSorted((a,b)=>compareKeys(a.order_key,b.order_key)).map(pin),meaning:'declared_shot_rhythm_only',mediaProof:'not_loaded',nativeState:'not_changed'});
}

export function projectRhythmStrip(query:RhythmQuery,source:RhythmSource):z.infer<typeof RhythmReportBodySchema>{try{return project(query,source);}catch(problem){if(problem instanceof RhythmError)throw problem;if(problem instanceof TimelineError&&['TIME_OVERFLOW','TIME_UNDERFLOW'].includes(problem.code))throw new RhythmError('INPUT_LIMIT','representable rhythm display time');throw new RhythmError('INVALID_INPUT','complete rhythm source and exact projection');}}

/** Local annotations are explicitly tied to the report's shot version, never to a percentage of a new edit. */
export function rhythmMarkerPosition(report:RhythmReport,shot:{id:string;version:number},offset:number){
  const span=report.spans.find(row=>same(row.shot,shot));if(!span||!Number.isFinite(offset)||offset<0)throw new RhythmError('INVALID_INPUT','marker exact original shot and nonnegative offset');
  const relative=seconds(offset),duration=rational(BigInt(span.duration.numerator),BigInt(span.duration.denominator));if(compare(relative,duration)>0)throw new RhythmError('INVALID_INPUT','marker outside original shot');const start=rational(BigInt(span.start.numerator),BigInt(span.start.denominator)),position=add(start,relative);return {time:wire(position),second:toSeconds(position)};
}

/** Compare every derived field to the frozen body; this is no independent native-history proof. */
export function rhythmReportMatches(query:RhythmQuery,report:RhythmReport):boolean{try{if(!jsonEqual(query,report.query))return false;const {digest:_,...body}=report;return jsonEqual(projectRhythmStrip(query,report.source),body);}catch{return false;}}
