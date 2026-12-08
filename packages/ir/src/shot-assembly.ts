import {z} from 'zod';
import {RevisionRef} from './legacy/v05-schema.js';
import {ShotMediaDossierSchema,shotMediaDossierMatches,type ShotMediaDossier} from './shot-media-dossier.js';
import {isPlannedShotTake,NativeShotTakeSchema} from './shot-take.js';
import {NativeShotSchema} from './anchor-native-schema.js';
import {WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {add,subtract,compare,rational,seconds,type Rational} from '@camery/timeline';

export const SHOT_ASSEMBLY_REPORT_BYTES=1048576;
export const ShotAssemblyOptionsSchema=z.strictObject({timing:z.enum(['planned','measured_if_available'])});
export type ShotAssemblyOptions=z.infer<typeof ShotAssemblyOptionsSchema>;
// Sums can combine 512 independent safe-integer playback denominators and decimal snapshot exponents.
export const ShotAssemblyTimeSchema=z.strictObject({numerator:z.string().max(10000).regex(/^-?(?:0|[1-9][0-9]*)$(?![\s\S])/),denominator:z.string().max(10000).regex(/^[1-9][0-9]*$(?![\s\S])/)});
const Span=z.strictObject({start:ShotAssemblyTimeSchema,end:ShotAssemblyTimeSchema,duration:ShotAssemblyTimeSchema});
const Policy=z.enum(['keep','detach','mute']);
const Counts=z.int().nonnegative().max(512);
export const ShotAssemblyReportSchema=z.strictObject({contractVersion:z.literal(1),ruleVersion:z.literal('shot-declared-assembly-v1'),sourceDigest:WorkbenchDraftHashSchema,shot:RevisionRef,options:ShotAssemblyOptionsSchema,basis:z.enum(['planned','declared_measured','planned_fallback']),targetDuration:ShotAssemblyTimeSchema,declaredDurationDifference:ShotAssemblyTimeSchema.nullable(),
  clips:z.array(z.strictObject({take:RevisionRef,kind:z.enum(['planned','declared_media']),span:Span.nullable(),audioPolicy:Policy,sourceIssueCodes:z.array(z.string().min(1).max(128)).max(16),sourceComplete:z.boolean(),outside:Span.nullable()})).max(512),
  bands:z.array(Span.extend({state:z.enum(['gap','overlap','planned_only','source_issues','declared_media']),activeCount:Counts,plannedCount:Counts,sourceProblemCount:Counts,declaredMediaCount:Counts,belowNanosecond:z.boolean()})).max(1025),
  seams:z.array(z.strictObject({left:RevisionRef,right:RevisionRef,leftPolicy:Policy,rightPolicy:Policy,at:ShotAssemblyTimeSchema,difference:ShotAssemblyTimeSchema,relation:z.enum(['contiguous','gap','overlap'])})).max(511),
  summary:z.strictObject({adopted:Counts,candidate:Counts,rejected:Counts,invalidIntervals:Counts,outsideClips:Counts,gap:ShotAssemblyTimeSchema,overlap:ShotAssemblyTimeSchema,plannedOnly:ShotAssemblyTimeSchema,sourceIssues:ShotAssemblyTimeSchema,declaredMedia:ShotAssemblyTimeSchema}),
  roundingPolicy:z.literal('exact_decimal_without_boundary_snapping'),audioCoverage:z.literal('take_policies_only_no_cues'),mediaProof:z.literal('not_loaded'),meaning:z.literal('single_shot_declaration_assembly_only')});
export type ShotAssemblyReport=z.infer<typeof ShotAssemblyReportSchema>;
export type ShotAssemblyTime=z.infer<typeof ShotAssemblyTimeSchema>;
const ZERO=rational(0n),NANO=seconds(1e-9),wire=(value:Rational)=>({numerator:value.numerator.toString(),denominator:value.denominator.toString()}),min=(a:Rational,b:Rational)=>compare(a,b)<0?a:b,max=(a:Rational,b:Rational)=>compare(a,b)>0?a:b;
export const shotAssemblyTime=(value:ShotAssemblyTime)=>rational(BigInt(value.numerator),BigInt(value.denominator));

/** Exact declaration arithmetic only. Raw gaps are not delivery failures or the native validator's rounding decision. */
export function prepareShotAssembly(input:ShotMediaDossier,optionsInput:ShotAssemblyOptions):ShotAssemblyReport{
  const page=ShotMediaDossierSchema.parse(input);if(!shotMediaDossierMatches(page))throw new Error('Shot assembly requires a complete matching native media dossier');
  return prepareShotAssemblyDeclarations({sourceDigest:page.digest,shot:page.shot,takes:page.takes.map(row=>({take:row.take,sourceIssueCodes:row.issues.map(issue=>issue.code),sourceComplete:!isPlannedShotTake(row.take)&&row.issues.length===0&&row.segment.value!==null&&row.asset!==null&&row.asset.value!==null}))},optionsInput);
}

const Declarations=z.strictObject({sourceDigest:WorkbenchDraftHashSchema,shot:NativeShotSchema,takes:z.array(z.strictObject({take:NativeShotTakeSchema,sourceIssueCodes:z.array(z.string().min(1).max(128)).max(16),sourceComplete:z.boolean()})).max(512)});
/** Callers prove complete source membership. This shared kernel does not fabricate a native dossier or grant authority. */
export function prepareShotAssemblyDeclarations(input:z.infer<typeof Declarations>,optionsInput:ShotAssemblyOptions):ShotAssemblyReport{
  const page=Declarations.parse(input),options=ShotAssemblyOptionsSchema.parse(optionsInput);if(new Set(page.takes.map(row=>row.take.id)).size!==page.takes.length||page.takes.some(row=>row.take.shot_id!==page.shot.id||row.sourceComplete&&(isPlannedShotTake(row.take)||row.sourceIssueCodes.length>0)))throw new Error('Shot assembly declaration membership');
  const measured=page.shot.duration.measured,useMeasured=options.timing==='measured_if_available'&&measured!==null,target=seconds(useMeasured?measured!:page.shot.duration.planned),basis=useMeasured?'declared_measured' as const:options.timing==='planned'?'planned' as const:'planned_fallback' as const;
  const selected=page.takes.filter(row=>row.take.status==='adopted').toSorted((a,b)=>compare(seconds(a.take.timeline_offset),seconds(b.take.timeline_offset))||(a.take.id<b.take.id?-1:a.take.id>b.take.id?1:0));
  type Clip={report:ShotAssemblyReport['clips'][number];start:Rational;end:Rational|null};
  const clips:Clip[]=selected.map(row=>{
    const take=row.take,planned=isPlannedShotTake(take),start=seconds(take.timeline_offset),sourceDuration=planned?null:subtract(seconds(take.source_out),seconds(take.source_in)),duration=planned?seconds(take.planned_duration):sourceDuration&&compare(sourceDuration,ZERO)>0?rational(sourceDuration.numerator*BigInt(take.playback_rate.denominator),sourceDuration.denominator*BigInt(take.playback_rate.numerator)):null,end=duration?add(start,duration):null;
    const sourceComplete=!planned&&row.sourceComplete;
    return {start,end,report:{take:{id:take.id,version:take.version},kind:planned?'planned':'declared_media',span:end&&duration?{start:wire(start),end:wire(end),duration:wire(duration)}:null,audioPolicy:take.audio_policy,sourceIssueCodes:row.sourceIssueCodes,sourceComplete,outside:end&&compare(end,target)>0?{start:wire(max(start,target)),end:wire(end),duration:wire(subtract(end,max(start,target)))}:null}};
  });
  type Event={at:Rational;starts:number[];ends:number[]};const events=new Map<string,Event>();
  function event(at:Rational){const key=at.numerator+'/'+at.denominator;let value=events.get(key);if(!value){value={at,starts:[],ends:[]};events.set(key,value);}return value;}
  event(ZERO);event(target);clips.forEach((clip,index)=>{if(!clip.end||compare(clip.start,target)>=0)return;const end=min(clip.end,target);if(compare(end,clip.start)<=0)return;event(clip.start).starts.push(index);event(end).ends.push(index);});
  const points=[...events.values()].sort((a,b)=>compare(a.at,b.at)),active=new Set<number>(),bands:ShotAssemblyReport['bands']=[];let plannedCount=0,sourceProblemCount=0,declaredMediaCount=0;
  function change(index:number,direction:1|-1){const clip=clips[index]!.report;if(clip.kind==='planned')plannedCount+=direction;else if(clip.sourceComplete)declaredMediaCount+=direction;else sourceProblemCount+=direction;}
  let gap=ZERO,overlap=ZERO,plannedOnly=ZERO,sourceIssues=ZERO,declaredMedia=ZERO;
  for(let index=0;index<points.length-1;index++){const current=points[index]!,next=points[index+1]!;for(const id of current.ends){active.delete(id);change(id,-1);}for(const id of current.starts){active.add(id);change(id,1);}const duration=subtract(next.at,current.at),state=active.size===0?'gap' as const:active.size>1?'overlap' as const:declaredMediaCount?'declared_media' as const:sourceProblemCount?'source_issues' as const:'planned_only' as const;
    bands.push({start:wire(current.at),end:wire(next.at),duration:wire(duration),state,activeCount:active.size,plannedCount,sourceProblemCount,declaredMediaCount,belowNanosecond:compare(duration,NANO)<=0});
    if(!active.size)gap=add(gap,duration);else if(declaredMediaCount)declaredMedia=add(declaredMedia,duration);else if(sourceProblemCount)sourceIssues=add(sourceIssues,duration);else plannedOnly=add(plannedOnly,duration);if(active.size>1)overlap=add(overlap,duration);
  }
  const timed=clips.filter((clip):clip is Clip&{end:Rational}=>clip.end!==null),seams:ShotAssemblyReport['seams']=[];for(let index=1;index<timed.length;index++){const left=timed[index-1]!,right=timed[index]!,difference=subtract(right.start,left.end),order=compare(difference,ZERO);seams.push({left:left.report.take,right:right.report.take,leftPolicy:left.report.audioPolicy,rightPolicy:right.report.audioPolicy,at:wire(right.start),difference:wire(difference),relation:order===0?'contiguous':order>0?'gap':'overlap'});}
  return ShotAssemblyReportSchema.parse({contractVersion:1,ruleVersion:'shot-declared-assembly-v1',sourceDigest:page.sourceDigest,shot:{id:page.shot.id,version:page.shot.version},options,basis,targetDuration:wire(target),declaredDurationDifference:measured===null?null:wire(subtract(seconds(measured),seconds(page.shot.duration.planned))),clips:clips.map(clip=>clip.report),bands,seams,summary:{adopted:selected.length,candidate:page.takes.filter(row=>row.take.status==='candidate').length,rejected:page.takes.filter(row=>row.take.status==='rejected').length,invalidIntervals:clips.filter(clip=>!clip.end).length,outsideClips:clips.filter(clip=>clip.report.outside).length,gap:wire(gap),overlap:wire(overlap),plannedOnly:wire(plannedOnly),sourceIssues:wire(sourceIssues),declaredMedia:wire(declaredMedia)},roundingPolicy:'exact_decimal_without_boundary_snapping',audioCoverage:'take_policies_only_no_cues',mediaProof:'not_loaded',meaning:'single_shot_declaration_assembly_only'});
}
