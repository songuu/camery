import type { ImportFormat, ImportUnit } from './types.js';
import { z } from 'zod';
export type SourceKind = 'novel' | 'script';
export interface SourceSummary {
  readonly documentId: string; readonly title: string; readonly kind: SourceKind;
  readonly format: ImportFormat; readonly revision: number;
}
export interface SourcePage extends SourceSummary {
  readonly sourceDigest: string; readonly originalDigest: string; readonly totalCharacters: number; readonly unitCount: number;
  readonly warnings: readonly string[];
  readonly excerpt: { readonly start: number; readonly end: number; readonly text: string };
  readonly units: readonly Omit<ImportUnit, 'fields'>[];
  readonly checkpoint: { readonly offset: number; readonly version: number } | null;
}
export interface SourceList { readonly items: readonly SourceSummary[]; readonly nextCursor: string | null }
export interface AppendReceipt extends SourceSummary {
  readonly sourceDigest: string; readonly duplicate: boolean; readonly batchRevision: number;
}
const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const Digest = z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const SourceWindowSchema=z.strictObject({expectedRevision:Integer.min(1),expectedSourceDigest:Digest});
export type SourceWindow=z.infer<typeof SourceWindowSchema>;
export const SourceUnitDirectorySchema=z.strictObject({documentId:Id,kind:z.enum(['novel','script']),revision:Integer.min(1),sourceDigest:Digest,totalCharacters:Integer.max(16_000_000),unitCount:Integer.max(100_001),filter:z.enum(['all','headings']),total:Integer.max(100_001),items:z.array(z.strictObject({ordinal:Integer,kind:z.enum(['frontmatter','chapter','scene','action','character','dialogue','parenthetical','transition','note','lyric','section','synopsis','title','unknown']),title:z.string().max(120),speaker:z.string().max(120).nullable(),labelTruncated:z.boolean(),start:Integer,end:Integer})).max(50),nextAfterOrdinal:Integer.nullable()});
export type SourceUnitDirectory=z.infer<typeof SourceUnitDirectorySchema>;
export const SourceImportPreviewSchema = z.strictObject({
  title: z.string().min(1).max(200), format: z.enum(['novel','fountain','csv','tsv','docx','epub','mobi','pdf']),
  sourceDigest: Digest, originalDigest: Digest, totalCharacters: Integer.min(1).max(16_000_000), unitCount: Integer.min(1).max(100_001),
  counts: z.array(z.strictObject({kind: SourceUnitDirectorySchema.shape.items.element.shape.kind, count: Integer.min(1).max(100_001)})).max(14),
  warnings: z.array(z.string().max(128)).max(64),
  excerpt: z.strictObject({start:z.literal(0),end:Integer,text:z.string().max(2000)}).refine(value=>value.end===value.text.length),
  firstUnits: z.array(SourceUnitDirectorySchema.shape.items.element).max(20),
  status:z.literal('parsed_preview'),stored:z.literal(false),approval:z.literal('not_checked'),
});
export type SourceImportPreview = z.infer<typeof SourceImportPreviewSchema>;
export const SourceOrdinalRangeSchema = z.strictObject({startOrdinal:Integer,endOrdinal:Integer.min(1)}).refine(value=>value.startOrdinal<value.endOrdinal);
export const SourcePreflightQuerySchema = z.strictObject({kind:z.enum(['novel','script']),expectedRevision:Integer.min(1),expectedSourceDigest:Digest,ordinalRanges:z.array(SourceOrdinalRangeSchema).min(1).max(128)})
  .refine(value=>value.ordinalRanges.every((range,index)=>index===0||range.startOrdinal>=value.ordinalRanges[index-1]!.endOrdinal));
export type SourcePreflightQuery = z.infer<typeof SourcePreflightQuerySchema>;
const SelectedSourceRange = z.strictObject({startOrdinal:Integer,endOrdinal:Integer.min(1),start:Integer,end:Integer.min(1)}).refine(value=>value.startOrdinal<value.endOrdinal&&value.start<value.end);
const SourceIssueLocator = z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('document'),offsetUnit:z.literal('utf16')}),
  z.strictObject({kind:z.literal('unit'),ordinal:Integer,start:Integer,end:Integer.min(1),offsetUnit:z.literal('utf16')}),
]);
export const SourcePreflightV1Schema = z.strictObject({
  version:z.literal(1),
  sourceRef:z.strictObject({documentId:Id,title:z.string().min(1).max(200),kind:z.enum(['novel','script']),format:z.enum(['novel','fountain','csv','tsv','docx','epub','mobi','pdf']),revision:Integer.min(1),sourceDigest:Digest,originalDigest:Digest,offsetUnit:z.literal('utf16'),totalCharacters:Integer.min(1).max(16_000_000),unitCount:Integer.min(1).max(100_001)}),
  selectedRanges:z.array(SelectedSourceRange).min(1).max(128),
  counts:z.strictObject({selectedUnits:Integer.min(1).max(100_001),selectedCharacters:Integer.min(1).max(16_000_000),byKind:z.array(z.strictObject({kind:SourceUnitDirectorySchema.shape.items.element.shape.kind,count:Integer.min(1).max(100_001)})).max(14)}),
  issues:z.array(z.strictObject({code:z.string().max(128),severity:z.enum(['block','warn']),locator:SourceIssueLocator,messageKey:z.enum(['source.import_warning','source.unknown_unit'])})).max(200),
  issueCount:Integer.max(100_065),issuesTruncated:z.boolean(),
  preview:z.strictObject({units:z.array(z.strictObject({ordinal:Integer,kind:SourceUnitDirectorySchema.shape.items.element.shape.kind,title:z.string().max(120),speaker:z.string().max(120).nullable(),labelTruncated:z.boolean(),start:Integer,end:Integer,unitEnd:Integer,text:z.string().max(20000)})).max(200),truncated:z.boolean()}),
  nextActions:z.array(z.strictObject({actionId:z.literal('story-bible'),enabled:z.boolean(),reasonCodes:z.array(z.enum(['MODULE_UNAVAILABLE','TASK_PERMISSION_REQUIRED','RANGE_NOT_SUPPORTED'])).max(3),sourceRevision:Integer.min(1),sourceDigest:Digest,selectedRanges:z.array(SelectedSourceRange).min(1).max(128)})).length(1),
  readOnly:z.literal(true),approval:z.literal('not_checked'),
});
export type SourcePreflightV1 = z.infer<typeof SourcePreflightV1Schema>;
export const SourcePreflightIssueQuerySchema=SourcePreflightQuerySchema.safeExtend({afterIndex:Integer.max(100064).optional(),limit:Integer.min(1).max(50).optional()});
export type SourcePreflightIssueQuery=z.infer<typeof SourcePreflightIssueQuerySchema>;
export const SourcePreflightIssuePageSchema=z.strictObject({version:z.literal(1),sourceRef:SourcePreflightV1Schema.shape.sourceRef,selectedRanges:SourcePreflightV1Schema.shape.selectedRanges,total:SourcePreflightV1Schema.shape.issueCount,items:z.array(z.strictObject({index:Integer.max(100064),issue:SourcePreflightV1Schema.shape.issues.element})).max(50),nextAfterIndex:Integer.max(100064).nullable(),readOnly:z.literal(true),approval:z.literal('not_checked')}).refine(value=>value.items.every((item,index)=>item.index<value.total&&(index===0||item.index===value.items[index-1]!.index+1))&&(value.nextAfterIndex===null||value.items.length>0&&value.nextAfterIndex===value.items.at(-1)!.index&&value.nextAfterIndex<value.total-1));
export type SourcePreflightIssuePage=z.infer<typeof SourcePreflightIssuePageSchema>;
export const SOURCE_SEARCH_PAGE_BYTES=262144;
export const SourceSearchQuerySchema=SourcePreflightQuerySchema.safeExtend({literal:z.string().min(1).max(256).refine(value=>value.isWellFormed()&&!value.includes('\0')),afterIndex:Integer.max(15_999_999).optional(),limit:Integer.min(1).max(50).optional()});
export type SourceSearchQuery=z.infer<typeof SourceSearchQuerySchema>;
export const SourceSearchPageSchema=z.strictObject({version:z.literal(1),sourceRef:SourcePreflightV1Schema.shape.sourceRef,selectedRanges:SourcePreflightV1Schema.shape.selectedRanges,literal:SourceSearchQuerySchema.shape.literal,total:Integer.max(16_000_000),items:z.array(z.strictObject({index:Integer.max(15_999_999),rangeIndex:Integer.max(127),start:Integer,end:Integer.min(1),excerpt:z.strictObject({start:Integer,end:Integer.min(1),text:z.string().max(386)}).refine(value=>value.end-value.start===value.text.length)})).max(50),nextAfterIndex:Integer.max(15_999_999).nullable(),readOnly:z.literal(true),approval:z.literal('not_checked')}).refine(value=>value.items.every((item,index)=>item.index<value.total&&item.start<item.end&&(index===0||item.index===value.items[index-1]!.index+1&&item.start>value.items[index-1]!.start))&&(value.nextAfterIndex===null||value.items.length>0&&value.nextAfterIndex===value.items.at(-1)!.index&&value.nextAfterIndex<value.total-1));
export type SourceSearchPage=z.infer<typeof SourceSearchPageSchema>;
const SummaryShape = { documentId: Id, title: z.string().max(200), kind: z.enum(['novel','script']), format: z.enum(['novel','fountain','csv','tsv','docx','epub','mobi','pdf']), revision: Integer.min(1) };
export const SourceSummarySchema: z.ZodType<SourceSummary> = z.strictObject(SummaryShape);
export const SourceListSchema: z.ZodType<SourceList> = z.strictObject({ items: z.array(SourceSummarySchema).max(50), nextCursor: z.string().max(136).nullable() });
export const SourcePageSchema: z.ZodType<SourcePage> = z.strictObject({ ...SummaryShape, sourceDigest: Digest, originalDigest: Digest,
  totalCharacters: Integer.max(16_000_000), unitCount: Integer.max(100_001), warnings: z.array(z.string().max(128)).max(64),
  excerpt: z.strictObject({ start: Integer, end: Integer, text: z.string().max(20000) }).refine(value => value.end - value.start === value.text.length),
  units: z.array(z.strictObject({ ordinal: Integer, kind: z.enum(['frontmatter','chapter','scene','action','character','dialogue','parenthetical','transition','note','lyric','section','synopsis','title','unknown']),
    title: z.string().max(120), start: Integer, end: Integer, speaker: z.string().max(120).nullable() })).max(200),
  checkpoint: z.strictObject({ offset: Integer, version: Integer.min(1) }).nullable(),
});
export const AppendReceiptSchema: z.ZodType<AppendReceipt> = z.strictObject({ ...SummaryShape, sourceDigest: Digest, duplicate: z.boolean(), batchRevision: Integer.min(1) }).refine(value => value.batchRevision <= value.revision);
export const ScriptReceiptSchema = z.strictObject({ ...SummaryShape, sourceDigest: Digest, duplicate: z.boolean() });
