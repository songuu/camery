import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),cursor=z.string().min(1).max(4096);
export const ScreenplayRunCatalogQuerySchema=z.strictObject({cursor:cursor.optional()});
export type ScreenplayRunCatalogQuery=z.infer<typeof ScreenplayRunCatalogQuerySchema>;
export const ScreenplayRunCatalogPageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,items:z.array(z.strictObject({runId:IntakeIdSchema,runDigest:hash})).max(20),nextCursor:cursor.nullable(),sourceStatus:z.literal('discovery_metadata'),readOnly:z.literal(true)}).refine(value=>new Set(value.items.map(row=>row.runId)).size===value.items.length&&(value.nextCursor===null||value.items.length>0));
export type ScreenplayRunCatalogPage=z.infer<typeof ScreenplayRunCatalogPageSchema>;
