import {z} from 'zod';
import {StableId,DialogueLine,LEGACY_SCHEMA_VERSION,DEVELOPMENT_SCHEMA_VERSION,OUTLINE_SCHEMA_VERSION,CONTINUITY_SCHEMA_VERSION,ANCHOR_NATIVE_SCHEMA_VERSION} from './schema';
import {IntakeIdSchema,TrendSignalInputSchema} from './trend-intake.js';
import {NativeTrendAnalyzeSchema,NativeTrendSelectorSchema} from './native-trend-source';
import {SharedCandidateSourceKindSchema,SharedCandidateSourceSchema} from './shared-candidates';

const stable=StableId.refine(value=>value.length===26);
const integer=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),positive=integer.min(1);
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const text=(max:number)=>z.string().min(1).max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const instant=TrendSignalInputSchema.shape.collectedAt;
const canonicalInstant=z.iso.datetime({precision:3}).refine(value=>{const date=new Date(value);return Number.isFinite(date.getTime())&&date.toISOString()===value;});
const mechanism=NativeTrendAnalyzeSchema.shape.mechanisms.element;
const position=z.strictObject({start:integer,end:positive}).refine(value=>value.start<value.end,{message:'Position must be a nonempty UTF-16 half-open range'});
const range=z.strictObject({start:integer,end:positive}).refine(value=>value.start<value.end&&value.end-value.start<=10_000,{message:'Source range must contain at most 10000 UTF-16 code units'});
const states=z.enum(['current','changed','deleted','unavailable']);
const signalId=z.string().regex(/^signal_[a-f0-9]{64}$(?![\s\S])/),itemId=z.string().regex(/^item_[a-f0-9]{64}$(?![\s\S])/);
const match=z.strictObject({
  signalId,itemId,collectorId:IntakeIdSchema,platform:IntakeIdSchema,url:TrendSignalInputSchema.shape.url,
  collectedAt:instant,publishedAt:instant.nullable(),receivedAt:instant,
  field:z.enum(['title','summary','quote']),positions:z.array(position).min(1).max(100_000),
});
const result=z.strictObject({
  segment:z.strictObject({id:stable,version:IntakeIdSchema,field:NativeTrendSelectorSchema.shape.field,text:text(10_000),mechanism}),
  windowStart:canonicalInstant,windowEnd:canonicalInstant,status:z.enum(['repeated_literal','insufficient_evidence']),
  distinctItemCount:integer.max(20_000),minDistinctItems:positive.max(100),
  matches:z.array(match).max(60_000),segmentPositions:z.array(position).min(1).max(10_000),
  mechanismsToAvoid:z.array(mechanism).max(16),suggestions:z.array(text(4000)).min(1).max(32),evidenceNote:text(4000),
  sourcePositions:z.array(position).min(1).max(10_000),
});
const source={
  projectKey:IntakeIdSchema,projectId:stable,packageId:stable,
  schemaVersion:z.enum([LEGACY_SCHEMA_VERSION,DEVELOPMENT_SCHEMA_VERSION,OUTLINE_SCHEMA_VERSION,CONTINUITY_SCHEMA_VERSION,ANCHOR_NATIVE_SCHEMA_VERSION]),
  snapshotRevision:positive,writeVersion:positive,selector:NativeTrendSelectorSchema,range,textLength:positive,
  episodeId:stable.nullable(),voiceKind:DialogueLine.shape.kind.nullable(),
};
const analysis=z.strictObject({
  configVersion:NativeTrendAnalyzeSchema.shape.configVersion,configHash:hash,asOf:canonicalInstant,windowStart:canonicalInstant,evidenceHash:hash,
  coverage:z.strictObject({
    observationCount:integer.max(20_000),collectorIds:z.array(IntakeIdSchema).max(128).refine(values=>new Set(values).size===values.length),
    platforms:z.array(IntakeIdSchema).max(16_384).refine(values=>new Set(values).size===values.length),
  }),
});
const common={contractVersion:z.literal(1),currentSnapshotRevision:positive.nullable(),currentWriteVersion:positive.nullable(),analysis,results:z.array(result).min(1).max(16),humanDecision:z.literal('pending')};
const native=z.strictObject({...common,kind:z.literal('native_trend_differentiation'),source:z.strictObject({...source,kind:z.literal('native_head')}),sourceState:states});
const candidate=z.strictObject({
  ...common,kind:z.literal('candidate_trend_differentiation'),candidateState:states,currentPreviewRevision:positive.nullable(),
  source:z.strictObject({
    ...source,kind:z.literal('candidate_preview'),
    candidate:z.strictObject({candidateId:stable,sourceKind:SharedCandidateSourceKindSchema,sourceState:SharedCandidateSourceSchema.shape.state,status:z.literal('candidate'),managed:z.literal(true),baseRevision:positive,previewRevision:positive,proof:hash}),
    blockingReasons:z.array(z.string().min(1).max(128)).max(32),
  }),
});

export const TrendReviewSourceSchema=z.discriminatedUnion('kind',[native.shape.source,candidate.shape.source]);
export const TrendReviewSourceHeadSchema=z.discriminatedUnion('kind',[
  native.shape.source.omit({selector:true,range:true,textLength:true,episodeId:true,voiceKind:true}),
  candidate.shape.source.omit({selector:true,range:true,textLength:true,episodeId:true,voiceKind:true}),
]);

function literalPositions(value:string,literal:string):Array<{start:number;end:number}>{
  const positions:Array<{start:number;end:number}>=[];
  if(!literal)return positions;
  for(let index=value.indexOf(literal);index!==-1;index=value.indexOf(literal,index+1))positions.push({start:index,end:index+literal.length});
  return positions;
}

/** An archive contract for actual rule output. Validation binds evidence and positions; it does not run an analysis. */
export const TrendReviewReportSchema=z.discriminatedUnion('kind',[native,candidate]).superRefine((report,context)=>{
  const fail=(path:(string|number)[],message:string)=>context.addIssue({code:'custom',path,message});
  const {source:origin,analysis:review}=report;
  if(origin.range.end>origin.textLength)fail(['source','range'],'Source range exceeds the complete source text');
  const line=origin.selector.collection==='lines',screenplay=origin.selector.stage==='screenplay';
  if((screenplay&&origin.episodeId===null)||(!screenplay&&origin.episodeId!==null)||(line&&origin.voiceKind===null)||(!line&&origin.voiceKind!==null))fail(['source'],'Native source ancestry and voice metadata must match the selected collection');
  if((report.currentSnapshotRevision===null)!==(report.currentWriteVersion===null))fail(['currentSnapshotRevision'],'Current head versions must be known or unavailable together');
  const end=Date.parse(review.asOf),start=Date.parse(review.windowStart);
  if(end-start!==30*86_400_000)fail(['analysis','windowStart'],'Literal evidence must use the complete thirty-day window');
  const mechanisms=new Set<string>(),signals=new Set<string>(),identities=new Map<string,string>();
  const first=report.results[0];
  for(const [index,entry] of report.results.entries()){
    const path=['results',index] as (string|number)[],segment=entry.segment;
    if(segment.id!==origin.selector.objectId||segment.version!==String(origin.selector.objectVersion)||segment.field!==origin.selector.field)fail([...path,'segment'],'Segment must identify the exact selected native field version');
    if(segment.text.length!==origin.range.end-origin.range.start||segment.text!==first?.segment.text)fail([...path,'segment','text'],'Every mechanism must use the same complete selected UTF-16 range');
    if(!segment.text.includes(segment.mechanism))fail([...path,'segment','mechanism'],'Mechanism must occur literally in the selected native text');
    if(mechanisms.has(segment.mechanism))fail([...path,'segment','mechanism'],'Mechanisms must be unique');mechanisms.add(segment.mechanism);
    if(entry.minDistinctItems!==first?.minDistinctItems)fail([...path,'minDistinctItems'],'All mechanisms must share one distinct-item threshold');
    if(entry.windowStart!==review.windowStart||entry.windowEnd!==review.asOf)fail(path,'Every mechanism must share the same evidence window');
    const expected=literalPositions(segment.text,segment.mechanism);
    if(entry.segmentPositions.length!==expected.length||entry.segmentPositions.some((location,offset)=>location.start!==expected[offset]?.start||location.end!==expected[offset]?.end))fail([...path,'segmentPositions'],'Segment positions must enumerate the actual literal occurrences');
    if(entry.sourcePositions.length!==entry.segmentPositions.length||entry.sourcePositions.some((location,offset)=>location.start!==origin.range.start+(entry.segmentPositions[offset]?.start??-1)||location.end!==origin.range.start+(entry.segmentPositions[offset]?.end??-1)))fail([...path,'sourcePositions'],'Source positions must be absolute offsets of the segment positions');
    const distinct=new Set(entry.matches.map(match=>match.itemId));
    if(entry.distinctItemCount!==distinct.size)fail([...path,'distinctItemCount'],'Distinct item count must match the complete evidence rows');
    const repeated=distinct.size>=entry.minDistinctItems;
    if(entry.status!==(repeated?'repeated_literal':'insufficient_evidence'))fail([...path,'status'],'Literal status must agree with the distinct-item threshold');
    if(repeated?(entry.mechanismsToAvoid.length!==1||entry.mechanismsToAvoid[0]!==segment.mechanism):entry.mechanismsToAvoid.length!==0)fail([...path,'mechanismsToAvoid'],'Avoidance guidance must refer only to the mechanism supported by this threshold');
    const seen=new Set<string>();let positionCount=0;
    for(const [matchIndex,evidence] of entry.matches.entries()){
      const evidencePath=[...path,'matches',matchIndex],key=JSON.stringify([evidence.signalId,evidence.field]);
      signals.add(evidence.signalId);
      if(seen.has(key))fail(evidencePath,'An observation field can only appear once per mechanism');seen.add(key);
      const identity=JSON.stringify([evidence.itemId,evidence.collectorId,evidence.platform,evidence.url,evidence.collectedAt,evidence.publishedAt,evidence.receivedAt]);
      if(identities.has(evidence.signalId)&&identities.get(evidence.signalId)!==identity)fail(evidencePath,'Fields of one immutable observation must share the same source identity');identities.set(evidence.signalId,identity);
      if(!review.coverage.collectorIds.includes(evidence.collectorId)||!review.coverage.platforms.includes(evidence.platform))fail(evidencePath,'Matched evidence must belong to the declared collector and platform coverage');
      const sourceAt=Date.parse(evidence.publishedAt??evidence.collectedAt);
      if(sourceAt<start||sourceAt>=end||Date.parse(evidence.collectedAt)>=end||Date.parse(evidence.receivedAt)>=end)fail(evidencePath,'Evidence must exist before the analysis cutoff and lie in its thirty-day source window');
      const fieldLength={title:400,summary:1000,quote:200}[evidence.field];
      if(evidence.positions.some((location,offset)=>location.end-location.start!==segment.mechanism.length||location.end>fieldLength||(offset>0&&location.start<=evidence.positions[offset-1]!.start)))fail([...evidencePath,'positions'],'Evidence positions must be ordered literal-sized ranges within the intake field bound');
      positionCount+=evidence.positions.length;
    }
    if(positionCount>100_000)fail([...path,'matches'],'Complete literal evidence exceeds the observation-position capacity');
  }
  if(signals.size>review.coverage.observationCount)fail(['analysis','coverage','observationCount'],'Matched observations cannot exceed the declared complete observation count');
  if(report.kind==='native_trend_differentiation'){
    if(report.sourceState==='current'&&report.currentSnapshotRevision===null)fail(['sourceState'],'Current native source state requires a successful later head read');
  }else{
    if((report.currentPreviewRevision===null)!==(report.currentSnapshotRevision===null))fail(['currentPreviewRevision'],'Candidate and current head versions must be known or unavailable together');
    if(report.candidateState==='current'&&(report.source.candidate.sourceState!=='current'||report.source.blockingReasons.includes('READ_DEPENDENCY_CHANGED')||report.currentSnapshotRevision!==origin.snapshotRevision||report.currentWriteVersion!==origin.writeVersion||report.currentPreviewRevision!==report.source.candidate.previewRevision))fail(['candidateState'],'A current candidate must retain its original current source and all captured versions');
  }
});
export type TrendReviewReport=z.infer<typeof TrendReviewReportSchema>;

export const TrendReviewReadQuerySchema=z.strictObject({
  reportId:z.string().regex(/^review_[a-f0-9]{64}$(?![\s\S])/),objectId:stable,candidateId:stable.nullable(),
  section:z.enum(['mechanisms','matches','source_positions']),mechanismIndex:integer.max(15).optional(),offset:z.union([integer,z.string().regex(/^(?:0|[1-9][0-9]{0,15})$(?![\s\S])/).transform(Number).pipe(integer)]).default(0),limit:positive.max(50).default(20),
}).refine(query=>query.section==='mechanisms'||query.mechanismIndex!==undefined,{message:'Evidence and position sections require an exact mechanism index'});
export type TrendReviewReadQuery=z.infer<typeof TrendReviewReadQuerySchema>;
