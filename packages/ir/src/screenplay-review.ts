import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {EditorialRowSchema} from './editorial-review';
import {SharedCandidateValueReferenceSchema} from './shared-candidates';
import {StableId} from './schema';
import {ContinuityLedgerSchema} from './continuity-schema';

export const SCREENPLAY_REVIEW_COMMAND_BYTES=8388608;
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),cursor=z.string().min(1).max(4096);
const text=(max:number)=>z.string().min(1).max(max).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const draft=z.record(z.string(),z.unknown()),range=z.strictObject({minMs:count,maxMs:count}).refine(value=>value.minMs<=value.maxMs);
const source={candidateId:IntakeIdSchema,candidateDigest:hash,expectedPreparationDigest:hash,draft};
export const ScreenplayReviewPreviewCommandSchema=z.strictObject(source);
export type ScreenplayReviewPreviewCommand=z.infer<typeof ScreenplayReviewPreviewCommandSchema>;
export const ScreenplayReviewPreviewSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,candidateId:IntakeIdSchema,candidateDigest:hash,preparationDigest:hash,contextDigest:hash,draftDigest:hash,previewDigest:hash,baseCurrentness:z.enum(['current','changed']),priorReview:z.strictObject({actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),digest:hash}).nullable(),canReview:z.boolean(),reason:z.enum(['available','writes_disabled','role_read_only','writer_not_configured','source_changed','already_reviewed','structural_errors','unresolved_errors']),outputDigest:hash.nullable(),output:SharedCandidateValueReferenceSchema.nullable(),outputSliceDigest:hash.nullable(),timing:z.strictObject({estimated:range,basis:z.literal('configured_unicode_letter_or_number_rate'),profile:z.strictObject({id:IntakeIdSchema,version:count.min(1)}),targetSeconds:z.number().finite().positive()}).nullable(),errorCount:count,warningCount:count,issueTotal:count,issueSliceDigest:hash,sourceStatus:z.literal('ephemeral_preview'),timingMeasured:z.literal(false),nativeAdopted:z.literal(false)})
  .refine(value=>value.errorCount+value.warningCount===value.issueTotal&&value.canReview===(value.reason==='available')&&(!value.canReview||value.errorCount===0&&value.output!==null&&value.priorReview===null&&value.baseCurrentness==='current')&&(value.output===null)===(value.outputDigest===null)&&(value.output===null)===(value.outputSliceDigest===null)&&(value.output===null)===(value.timing===null));
export type ScreenplayReviewPreview=z.infer<typeof ScreenplayReviewPreviewSchema>;
export const ScreenplayReviewIssueRowSchema=EditorialRowSchema.extend({issueId:text(3000),severity:z.enum(['error','warning']),detail:text(2000)});
export const ScreenplayReviewIssuesQuerySchema=ScreenplayReviewPreviewCommandSchema.extend({expectedPreviewDigest:hash,cursor:cursor.optional(),limit:count.min(1).max(50).optional()});
export type ScreenplayReviewIssuesQuery=z.infer<typeof ScreenplayReviewIssuesQuerySchema>;
const scope={contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,candidateId:IntakeIdSchema,previewDigest:hash,sliceDigest:hash};
export const ScreenplayReviewIssuesPageSchema=z.strictObject({...scope,total:count,items:z.array(ScreenplayReviewIssueRowSchema).max(50),nextCursor:cursor.nullable()});
export type ScreenplayReviewIssuesPage=z.infer<typeof ScreenplayReviewIssuesPageSchema>;
export const ScreenplayReviewValueQuerySchema=ScreenplayReviewPreviewCommandSchema.extend({expectedPreviewDigest:hash,section:z.enum(['issues','output_record']),index:count,expectedSliceDigest:hash,expectedDigest:hash,cursor:cursor.optional(),limit:count.min(256).max(262144).optional()});
export type ScreenplayReviewValueQuery=z.infer<typeof ScreenplayReviewValueQuerySchema>;
export const ScreenplayReviewValuePageSchema=z.strictObject({...scope,section:z.enum(['issues','output_record']),index:count,digest:hash,total:count.min(1),offset:count,data:z.string().min(1).max(349526).regex(/^[A-Za-z0-9_-]+$(?![\s\S])/),nextCursor:cursor.nullable()});
export type ScreenplayReviewValuePage=z.infer<typeof ScreenplayReviewValuePageSchema>;
export const ScreenplayReviewCommandSchema=z.strictObject({candidateId:IntakeIdSchema,candidateDigest:hash,draft,waivers:z.array(z.strictObject({issueId:text(3000),reason:text(1000)})).max(65536)}).refine(value=>new Set(value.waivers.map(row=>row.issueId)).size===value.waivers.length);
export type ScreenplayReviewCommand=z.infer<typeof ScreenplayReviewCommandSchema>;
export const ScreenplayReviewReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,candidateId:IntakeIdSchema,candidateDigest:hash,outputDigest:hash,draftDigest:hash,decisionDigest:hash,actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),digest:hash,waiverCount:count,issueCount:count,estimated:range,record:SharedCandidateValueReferenceSchema,sourceStatus:z.literal('historical_integrity'),timingMeasured:z.literal(false),nativeAdopted:z.literal(false)});
export type ScreenplayReviewReceipt=z.infer<typeof ScreenplayReviewReceiptSchema>;
export const ScreenplayReferenceCollectionSchema=z.enum(['characters','locations','outline_beats']);
export type ScreenplayReferenceCollection=z.infer<typeof ScreenplayReferenceCollectionSchema>;
export const ScreenplayReferenceQuerySchema=z.strictObject({candidateId:IntakeIdSchema,candidateDigest:hash,expectedPreparationDigest:hash,expectedContextDigest:hash,expectedReportDigest:hash,collection:ScreenplayReferenceCollectionSchema,search:z.string().max(120).refine(value=>value.isWellFormed()&&!value.includes('\0')).default(''),cursor:cursor.optional()});
export type ScreenplayReferenceQuery=z.infer<typeof ScreenplayReferenceQuerySchema>;
export const ScreenplayReferenceRowSchema=z.strictObject({index:count,id:StableId,version:count.min(1),label:text(500),order:count.min(1).nullable()});
export type ScreenplayReferenceRow=z.infer<typeof ScreenplayReferenceRowSchema>;
export const ScreenplayReferencePageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,candidateId:IntakeIdSchema,candidateDigest:hash,preparationDigest:hash,contextDigest:hash,reportDigest:hash,collection:ScreenplayReferenceCollectionSchema,search:z.string().max(120),catalogDigest:hash,baseCurrentness:z.enum(['current','changed']),total:count,items:z.array(ScreenplayReferenceRowSchema).max(20),nextCursor:cursor.nullable(),sourceStatus:z.literal('frozen_context_metadata'),authority:z.literal('selection_only'),readOnly:z.literal(true)}).refine(value=>value.items.every((row,index)=>row.index<value.total&&(index===0||row.index===value.items[index-1]!.index+1))&&new Set(value.items.map(row=>row.id)).size===value.items.length&&(value.nextCursor===null||value.items.length>0));
export type ScreenplayReferencePage=z.infer<typeof ScreenplayReferencePageSchema>;
export const ScreenplayStructureQuerySchema=ScreenplayReferenceQuerySchema.omit({collection:true,search:true,cursor:true});
export type ScreenplayStructureQuery=z.infer<typeof ScreenplayStructureQuerySchema>;
const localId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$(?![\s\S])/),pin=z.strictObject({id:StableId,version:count.min(1)});
export const ScreenplayOpeningHookTypeSchema=z.enum(['conflict','mystery','danger','identity','contrast']);
export const ScreenplayClosingHookTypeSchema=z.enum(['life_or_death','partial_reveal','first_counterattack','escalation','identity_near','choice']);
export const ScreenplayStructureContextSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,candidateId:IntakeIdSchema,candidateDigest:hash,preparationDigest:hash,contextDigest:hash,reportDigest:hash,episode:z.strictObject({id:StableId,number:count.min(1).max(100),title:text(120)}),outlineHooks:z.strictObject({opening:z.strictObject({type:ScreenplayOpeningHookTypeSchema,text:text(500),beat:pin}),closing:z.strictObject({type:ScreenplayClosingHookTypeSchema,text:text(500),beat:pin})}),firstEpisode:z.strictObject({id:IntakeIdSchema,version:count.min(1),modules:z.array(z.strictObject({id:localId,label:text(120),purpose:text(1000),minBeats:count.min(1).max(2048),requiredKinds:z.array(z.enum(['action','dialogue','narration'])).max(3)})).length(5)}).nullable(),baseCurrentness:z.enum(['current','changed']),sourceStatus:z.literal('frozen_context_metadata'),authority:z.literal('editing_guidance_only'),readOnly:z.literal(true),digest:hash}).refine(value=>value.firstEpisode===null||new Set(value.firstEpisode.modules.map(row=>row.id)).size===5);
export type ScreenplayStructureContext=z.infer<typeof ScreenplayStructureContextSchema>;
export const ScreenplayCitationCatalogQuerySchema=ScreenplayStructureQuerySchema.extend({search:z.string().max(120).refine(value=>value.isWellFormed()&&!value.includes('\0')).default(''),cursor:cursor.optional()});
export type ScreenplayCitationCatalogQuery=z.infer<typeof ScreenplayCitationCatalogQuerySchema>;
const citationSourceRow=z.strictObject({index:count,referenceId:IntakeIdSchema,referenceDigest:hash,path:text(256),kind:z.enum(['reviewed_bible','original_development']),quoteCount:count,textLength:count});
export type ScreenplayCitationSourceRow=z.infer<typeof citationSourceRow>;
const citationAddress={contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,candidateId:IntakeIdSchema,candidateDigest:hash,preparationDigest:hash,contextDigest:hash,reportDigest:hash,baseCurrentness:z.enum(['current','changed']),readOnly:z.literal(true)};
export const ScreenplayCitationCatalogPageSchema=z.strictObject({...citationAddress,search:z.string().max(120),catalogDigest:hash,total:count,items:z.array(citationSourceRow).max(20),nextCursor:cursor.nullable(),sourceStatus:z.literal('frozen_context_metadata'),authority:z.literal('selection_only')});
export type ScreenplayCitationCatalogPage=z.infer<typeof ScreenplayCitationCatalogPageSchema>;
export const ScreenplayCitationQuotesQuerySchema=ScreenplayStructureQuerySchema.extend({referenceId:IntakeIdSchema,expectedReferenceDigest:hash,cursor:cursor.optional()});
export type ScreenplayCitationQuotesQuery=z.infer<typeof ScreenplayCitationQuotesQuerySchema>;
export const ScreenplayCitationQuotesPageSchema=z.strictObject({...citationAddress,referenceId:IntakeIdSchema,referenceDigest:hash,path:text(256),kind:z.enum(['reviewed_bible','original_development']),total:count,items:z.array(z.strictObject({index:count,quote:text(2000),digest:hash})).max(20),nextCursor:cursor.nullable(),sourceStatus:z.literal('registered_quote_evidence'),authority:z.literal('citation_evidence_only')});
export type ScreenplayCitationQuotesPage=z.infer<typeof ScreenplayCitationQuotesPageSchema>;
export const ScreenplayPreviousCollectionSchema=z.enum(['facts','knowledge','characters','threads']);
export type ScreenplayPreviousCollection=z.infer<typeof ScreenplayPreviousCollectionSchema>;
export const ScreenplayPreviousQuerySchema=ScreenplayStructureQuerySchema.extend({collection:ScreenplayPreviousCollectionSchema,search:z.string().max(120).refine(value=>value.isWellFormed()&&!value.includes('\0')).default(''),cursor:cursor.optional()});
export type ScreenplayPreviousQuery=z.infer<typeof ScreenplayPreviousQuerySchema>;
const previous=z.strictObject({episode:z.strictObject({id:StableId,version:count.min(1),number:count.min(1).max(100)}),snapshot:pin,adoptedRevision:count.min(1),proofDigest:hash,ledgerDigest:hash,nativeProjectId:StableId,packageId:StableId,ledgerSnapshotRevision:count.min(1)});
const priorPage={...citationAddress,search:z.string().max(120),catalogDigest:hash,previous:previous.nullable(),total:count,nextCursor:cursor.nullable(),sourceStatus:z.literal('frozen_predecessor_evidence'),authority:z.literal('historical_constraints_only')};
export const ScreenplayPreviousPageSchema=z.discriminatedUnion('collection',[
  z.strictObject({...priorPage,collection:z.literal('facts'),items:z.array(z.strictObject({index:count,digest:hash,record:ContinuityLedgerSchema.shape.facts.element})).max(20)}),
  z.strictObject({...priorPage,collection:z.literal('knowledge'),items:z.array(z.strictObject({index:count,digest:hash,record:ContinuityLedgerSchema.shape.knowledge.element})).max(20)}),
  z.strictObject({...priorPage,collection:z.literal('characters'),items:z.array(z.strictObject({index:count,digest:hash,record:ContinuityLedgerSchema.shape.characters.element})).max(20)}),
  z.strictObject({...priorPage,collection:z.literal('threads'),items:z.array(z.strictObject({index:count,digest:hash,record:ContinuityLedgerSchema.shape.threads.element})).max(20)}),
]).refine(value=>(value.previous!==null||value.total===0&&value.items.length===0&&value.nextCursor===null)&&value.items.every((row,index)=>row.index<value.total&&(index===0||row.index===value.items[index-1]!.index+1))&&(value.items.length===0?value.total===0&&value.nextCursor===null:(value.nextCursor!==null)===(value.items.at(-1)!.index+1<value.total)));
export type ScreenplayPreviousPage=z.infer<typeof ScreenplayPreviousPageSchema>;
