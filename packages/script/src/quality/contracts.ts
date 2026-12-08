import {z} from 'zod';
import {AgentIssueSchema} from '@camery/agents/issue-schema';
import {Id,Hash,Integer,Text} from '../contracts.js';
import {OutlineContextSchema,OutlineOutputSchema} from '../outline/contracts.js';
import {ScreenplayContextSchema,ScreenplayDraftSchema} from '../screenplay/contracts.js';
export const QUALITY_MATERIAL_BYTES=67108864,QUALITY_REPORT_BYTES=16777216;
export const QualityPhaseSchema=z.enum(['story','continuity','production']);
export type QualityPhase=z.infer<typeof QualityPhaseSchema>;
export const QualityScopeSchema=z.strictObject({tenantId:Id,projectId:Id,taskId:Id,objectId:Id,sourceDigest:Hash});
export type QualityScope=z.infer<typeof QualityScopeSchema>;
export const QualitySubjectSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('outline'),context:OutlineContextSchema,output:OutlineOutputSchema}),
  z.strictObject({kind:z.literal('screenplay'),context:ScreenplayContextSchema,draft:ScreenplayDraftSchema,outline:z.strictObject({context:OutlineContextSchema,output:OutlineOutputSchema})}),
]);
export type QualitySubject=z.infer<typeof QualitySubjectSchema>;
export const QualityTextSchema=z.strictObject({id:Id,path:Text(1000),text:Text(524288),episodeNumber:Integer.min(1).max(100).nullable()});
export const QualityNameSchema=z.strictObject({id:Id,path:Text(1000),name:Text(120),principal:z.boolean(),episodeNumber:Integer.min(1).max(100).nullable()});
export const QualityCatalogInputSchema=z.strictObject({scope:QualityScopeSchema,texts:z.array(QualityTextSchema).max(65536),names:z.array(QualityNameSchema).max(16384)});
export type QualityCatalogInput=z.infer<typeof QualityCatalogInputSchema>;
export const QualityEvidenceSchema=z.strictObject({path:Text(1000),start:Integer.nullable(),end:Integer.nullable(),quote:Text(8000).nullable()});
export const QualityFindingDetailSchema=z.strictObject({code:Id,origin:z.enum(['structural','configured','model']),phase:QualityPhaseSchema,waivable:z.boolean(),path:AgentIssueSchema.shape.path,severity:AgentIssueSchema.shape.severity,problem:Text(8000),audienceImpact:Text(8000),suggestion:Text(8000),ripple:z.array(Text(8000)).max(100),evidence:z.array(QualityEvidenceSchema).min(1).max(256)});
export const QualityFindingSchema=z.strictObject({id:Id,sourceDigest:Hash,code:Id,origin:QualityFindingDetailSchema.shape.origin,phase:QualityPhaseSchema,waivable:z.boolean(),issue:AgentIssueSchema,evidence:QualityFindingDetailSchema.shape.evidence});
export type QualityFinding=z.infer<typeof QualityFindingSchema>;
export const QualityGateReportSchema=z.strictObject({version:z.literal(1),kind:z.literal('deterministic_quality'),scope:QualityScopeSchema,policy:z.strictObject({id:Id,revision:Integer.min(1)}),findings:z.array(QualityFindingSchema).max(65536),verdict:z.enum(['blocked','needs_review','clear']),evidenceScope:z.literal('text'),mediaQualityVerified:z.literal(false)});
export type QualityGateReport=z.infer<typeof QualityGateReportSchema>;
export const QualityCatalogReportSchema=z.strictObject({version:z.literal(1),kind:z.literal('configured_quality'),scope:QualityScopeSchema,policy:z.strictObject({id:Id,revision:Integer.min(1)}),guidanceStatus:z.literal('unvalidated'),findings:z.array(QualityFindingSchema).max(65536),scores:z.array(z.strictObject({episodeNumber:Integer.min(1).max(100).nullable(),raw:z.number().finite(),bounded:z.number().finite().min(0),tier1:Integer,tier2:Integer,tier3:Integer})).max(101),requiresHumanReview:z.literal(true),mediaQualityVerified:z.literal(false)});
export type QualityCatalogReport=z.infer<typeof QualityCatalogReportSchema>;
export * from './policy-contracts.js';
export {QualityError} from './errors.js';
