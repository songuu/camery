import {z} from 'zod';
import {AnchorRetainedSourcesSchema} from './anchor-native-retention.js';
import {StableId} from './schema';
import {WorkbenchCandidateSummarySchema,WorkbenchDifferenceSchema,WorkbenchExpectationSchema,WorkbenchIssueSchema,WorkbenchOperationSummarySchema,WorkbenchRejectSchema,WorkbenchScopeSchema} from './workbench';
import {CandidateReceiptSchema} from './candidate-receipts';
import {WorkbenchAgentOriginSchema,CandidateAuthorKindSchema,candidateAgentProvenanceMatches} from './workbench-agent-provenance.js';
import {WorkbenchCompensationOriginSchema,compensationProvenanceMatches} from './workbench-compensation-origin.js';

export const SHARED_CANDIDATE_PAGE_LIMIT=200;
// The server budgets the complete serialized response envelope, including its request ID.
export const SHARED_CANDIDATE_ENVELOPE_BYTES=960*1024;
const ordinaryId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const stableId=StableId.refine(value=>value.length===26);
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const integer=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const revision=integer.min(1);
const messageCount=integer.max(131072);
const cursor=z.string().min(1).max(4096);
// Query strings are canonical decimal selectors; null and booleans must never coerce into positions.
const limit=z.union([z.number(),z.string().regex(/^[1-9][0-9]{0,2}$(?![\s\S])/).transform(Number)]).pipe(z.number().int().min(1).max(SHARED_CANDIDATE_PAGE_LIMIT));
const pagination={cursor:cursor.optional(),limit:limit.optional()};
const nativeBinding={contractVersion:z.literal(2),projectKey:ordinaryId,projectId:stableId,snapshotRevision:revision,writeVersion:revision};
export const SharedCandidateSourceKindSchema=z.enum(['manual','development','outline','screenplay','unmanaged']);
export type SharedCandidateSourceKind=z.infer<typeof SharedCandidateSourceKindSchema>;
export const SharedCandidateSourceSchema=z.strictObject({kind:SharedCandidateSourceKindSchema,sourceKey:ordinaryId.nullable(),runId:ordinaryId.nullable(),state:z.enum(['current','stale','unavailable','pending','unchecked'])}).superRefine((value,context)=>{
  if((value.kind==='manual'||value.kind==='unmanaged')&&(value.sourceKey!==null||value.runId!==null))context.addIssue({code:'custom',message:'Manual and unmanaged sources cannot claim a source key or generation run'});
  if((value.kind==='development'||value.kind==='outline')&&value.sourceKey!==value.runId)context.addIssue({code:'custom',message:'Development and Outline source keys must match their actual run'});
});
export type SharedCandidateSource=z.infer<typeof SharedCandidateSourceSchema>;
export const SharedCandidateAtomicScopeSchema=z.strictObject({unit:z.enum(['change','project','episode','ledger_snapshot']),scope:WorkbenchScopeSchema.extend({id:stableId})})
  .refine(value=>value.unit==='change'||value.scope.kind===(value.unit==='project'?'project':'episode'),{message:'Atomic unit must match its native permission scope'});
export type SharedCandidateAtomicScope=z.infer<typeof SharedCandidateAtomicScopeSchema>;
/** Digests and lengths describe the complete JSON UTF-8 value; the consumer verifies the actual bytes. */
export const SharedCandidateValueReferenceSchema=z.discriminatedUnion('encoding',[
  z.strictObject({encoding:z.literal('inline'),value:z.record(z.string(),z.unknown()),digest:hash,byteLength:integer.min(1)}),
  z.strictObject({encoding:z.literal('base64url-json-utf8'),digest:hash,byteLength:integer.min(1)}),
]);
export type SharedCandidateValueReference=z.infer<typeof SharedCandidateValueReferenceSchema>;
export const SharedCandidateDifferenceSchema=z.strictObject({collection:WorkbenchDifferenceSchema.shape.collection,id:stableId,kind:WorkbenchDifferenceSchema.shape.kind,before:SharedCandidateValueReferenceSchema.nullable(),after:SharedCandidateValueReferenceSchema.nullable()})
  .refine(value=>value.kind==='add'?value.before===null&&value.after!==null:value.kind==='remove'?value.before!==null&&value.after===null:value.before!==null&&value.after!==null,{message:'Difference values must match add, remove or replace semantics'});
export type SharedCandidateDifference=z.infer<typeof SharedCandidateDifferenceSchema>;

/** Catalog headers identify the owner; they do not promise a currently authorized source action. */
export const SharedCandidateSummarySchema=z.strictObject({
  contractVersion:z.literal(2),projectKey:ordinaryId,candidateId:stableId,applicationId:ordinaryId.nullable(),managed:z.boolean(),status:WorkbenchCandidateSummarySchema.shape.status,
  authorId:stableId,authorKey:ordinaryId.nullable(),createdAt:z.iso.datetime({precision:3}).nullable(),baseRevision:revision,operationCount:integer.nullable(),source:SharedCandidateSourceSchema,atomicScope:SharedCandidateAtomicScopeSchema.nullable(),authorKind:CandidateAuthorKindSchema.optional(),workbenchAgent:WorkbenchAgentOriginSchema.optional(),compensation:WorkbenchCompensationOriginSchema.optional(),
}).superRefine((value,context)=>{
  if(!candidateAgentProvenanceMatches(value))context.addIssue({code:'custom',message:'Workbench agent provenance must match the actual managed agent author'});
  if(!compensationProvenanceMatches(value))context.addIssue({code:'custom',message:'Compensation provenance must match the actual managed human author'});
  if(value.managed!==(value.source.kind!=='unmanaged'))context.addIssue({code:'custom',message:'Candidate ownership must match its unique source'});
  if(value.source.kind==='screenplay'&&value.operationCount!==null&&value.operationCount>18560)context.addIssue({code:'custom',message:'Screenplay operation count exceeds its complete episode budget'});
});
export type SharedCandidateSummary=z.infer<typeof SharedCandidateSummarySchema>;
export const SharedCandidateDetailSchema=SharedCandidateSummarySchema.safeExtend({
  projectId:stableId,snapshotRevision:revision,writeVersion:revision,baseWriteVersion:revision.nullable(),counts:z.strictObject({operations:integer,differences:integer.nullable(),issues:messageCount,warnings:messageCount}),
  canAdopt:z.boolean(),canReject:z.boolean(),blockingReasons:z.array(z.string().min(1).max(128)).max(32),preparation:CandidateReceiptSchema.nullable(),retainedSources:AnchorRetainedSourcesSchema.optional(),
}).superRefine((value,context)=>{
  if(value.operationCount!==null&&value.operationCount!==value.counts.operations)context.addIssue({code:'custom',message:'Complete operation total must match the known catalog count'});
  if(value.source.kind==='screenplay'&&value.counts.operations>18560)context.addIssue({code:'custom',message:'Screenplay operation count exceeds its complete episode budget'});
  if((value.canAdopt||value.canReject)&&(!value.managed||value.status!=='candidate'||value.atomicScope===null))context.addIssue({code:'custom',message:'Decisions require a managed candidate with an exact atomic scope'});
  if(value.canAdopt&&value.source.state!=='current')context.addIssue({code:'custom',message:'Adoption requires a currently verified source'});
  if(value.counts.differences===null&&value.blockingReasons.length===0)context.addIssue({code:'custom',message:'Unavailable differences require an explicit blocking reason'});
  const receipt=value.preparation;
  if(receipt&&(receipt.projectKey!==value.projectKey||receipt.candidateId!==value.candidateId||receipt.kind!=='preparation'||receipt.requestId!==value.applicationId))context.addIssue({code:'custom',message:'Preparation acknowledgement must match the actual candidate and application'});
});
export type SharedCandidateDetail=z.infer<typeof SharedCandidateDetailSchema>;

function completePage(value:{total:number;items:unknown[];nextCursor:string|null},context:z.RefinementCtx):void{
  if(value.items.length>value.total||value.nextCursor!==null&&(value.items.length===0||value.items.length===value.total))context.addIssue({code:'custom',message:'Page rows and continuation must agree with the complete filtered total'});
}
export const SharedCandidateCatalogQuerySchema=WorkbenchExpectationSchema.extend({sourceKind:SharedCandidateSourceKindSchema.optional(),runId:ordinaryId.optional(),...pagination});
export type SharedCandidateCatalogQuery=z.infer<typeof SharedCandidateCatalogQuerySchema>;
export const SharedCandidateCatalogPageSchema=z.strictObject({...nativeBinding,total:integer,items:z.array(SharedCandidateSummarySchema).max(SHARED_CANDIDATE_PAGE_LIMIT),nextCursor:cursor.nullable()}).superRefine(completePage);
export type SharedCandidateCatalogPage=z.infer<typeof SharedCandidateCatalogPageSchema>;
/** Source kind is a routing address, never an ownership claim accepted in a decision body. */
export const SharedCandidateSelectorSchema=z.strictObject({candidateId:stableId,sourceKind:SharedCandidateSourceKindSchema});
export type SharedCandidateSelector=z.infer<typeof SharedCandidateSelectorSchema>;
const section=z.enum(['operations','differences','issues','warnings']);
export const SharedCandidateEvidenceQuerySchema=WorkbenchExpectationSchema.extend({section,...pagination});
export type SharedCandidateEvidenceQuery=z.infer<typeof SharedCandidateEvidenceQuerySchema>;
const evidenceBinding={...nativeBinding,...SharedCandidateSelectorSchema.shape,nextCursor:cursor.nullable()};
export const SharedCandidateEvidencePageSchema=z.discriminatedUnion('section',[
  z.strictObject({...evidenceBinding,section:z.literal('operations'),total:integer,items:z.array(WorkbenchOperationSummarySchema).max(SHARED_CANDIDATE_PAGE_LIMIT)}),
  z.strictObject({...evidenceBinding,section:z.literal('differences'),total:integer,items:z.array(SharedCandidateDifferenceSchema).max(SHARED_CANDIDATE_PAGE_LIMIT)}),
  z.strictObject({...evidenceBinding,section:z.literal('issues'),total:messageCount,items:z.array(WorkbenchIssueSchema).max(SHARED_CANDIDATE_PAGE_LIMIT)}),
  z.strictObject({...evidenceBinding,section:z.literal('warnings'),total:messageCount,items:z.array(WorkbenchIssueSchema).max(SHARED_CANDIDATE_PAGE_LIMIT)}),
]).superRefine((value,context)=>{
  completePage(value,context);
  if(value.section==='operations'&&value.sourceKind==='screenplay'&&value.total>18560)context.addIssue({code:'custom',message:'Screenplay operation count exceeds its complete episode budget'});
});
export type SharedCandidateEvidencePage=z.infer<typeof SharedCandidateEvidencePageSchema>;
export const SharedCandidateCompareSelectorSchema=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('head')}),z.strictObject({kind:z.literal('candidate'),candidateId:stableId}),z.strictObject({kind:z.literal('base'),candidateId:stableId})]);
export type SharedCandidateCompareSelector=z.infer<typeof SharedCandidateCompareSelectorSchema>;
const comparison={left:SharedCandidateCompareSelectorSchema,right:SharedCandidateCompareSelectorSchema};
export const SharedCandidateCompareQuerySchema=WorkbenchExpectationSchema.extend({...comparison,...pagination});
export type SharedCandidateCompareQuery=z.infer<typeof SharedCandidateCompareQuerySchema>;
export const SharedCandidateComparePageSchema=z.strictObject({...nativeBinding,...comparison,total:integer,items:z.array(SharedCandidateDifferenceSchema).max(SHARED_CANDIDATE_PAGE_LIMIT),nextCursor:cursor.nullable()}).superRefine(completePage);
export type SharedCandidateComparePage=z.infer<typeof SharedCandidateComparePageSchema>;
const valueAddress={...comparison,side:z.enum(['before','after']),collection:WorkbenchDifferenceSchema.shape.collection,id:stableId};
const valueLimit=z.union([z.number(),z.string().regex(/^[1-9][0-9]{0,5}$(?![\s\S])/).transform(Number)]).pipe(z.number().int().min(1).max(262144));
export const SharedCandidateValueQuerySchema=WorkbenchExpectationSchema.extend({...valueAddress,expectedDigest:hash,cursor:cursor.optional(),limit:valueLimit.optional()});
export type SharedCandidateValueQuery=z.infer<typeof SharedCandidateValueQuerySchema>;
const valueData=z.string().min(2).max(349528).regex(/^[A-Za-z0-9_-]+$(?![\s\S])/).refine(value=>value.length%4!==1,{message:'Expected unpadded base64url bytes'});
export const SharedCandidateValuePageSchema=z.strictObject({...nativeBinding,...valueAddress,encoding:z.literal('base64url-json-utf8'),digest:hash,total:integer.min(1),offset:integer,data:valueData,nextCursor:cursor.nullable()})
  .refine(value=>{
    const bytes=Math.floor(value.data.length*3/4),remaining=value.total-value.offset;
    return bytes<=262144&&bytes<=remaining&&(bytes<remaining)===(value.nextCursor!==null);
  },{message:'Value bytes, offset and continuation must match the complete value length'});
export type SharedCandidateValuePage=z.infer<typeof SharedCandidateValuePageSchema>;
export const SharedCandidateAdoptCommandSchema=WorkbenchExpectationSchema.extend({scope:SharedCandidateAtomicScopeSchema});
export type SharedCandidateAdoptCommand=z.infer<typeof SharedCandidateAdoptCommandSchema>;
export const SharedCandidateRejectCommandSchema=SharedCandidateAdoptCommandSchema.extend({reason:WorkbenchRejectSchema.shape.reason});
export type SharedCandidateRejectCommand=z.infer<typeof SharedCandidateRejectCommandSchema>;
