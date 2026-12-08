import {z} from 'zod';
import {Shot} from './legacy/v05-schema.js';

const Text=(max:number)=>z.string().min(1).max(max).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const unique=<S extends z.ZodType>(schema:S,min:number,max:number)=>z.array(schema).min(min).max(max).refine(values=>new Set(values).size===values.length);
export const ShotCardIntentSchema=z.enum(['dialogue','discovery','pursuit','emotion','power','decision','orientation','transition','suspense','time','action','aftermath']);
export const shotCardIntentLabels:Readonly<Record<z.infer<typeof ShotCardIntentSchema>,string>>=Object.freeze({dialogue:'对话',discovery:'发现',pursuit:'追逐',emotion:'情绪',power:'权力变化',decision:'决定',orientation:'空间交代',transition:'转场',suspense:'悬念',time:'时间推进',action:'动作',aftermath:'事件余波'});
export const ShotCardContentSchema=z.strictObject({family:z.enum(['recipe','technique']),intents:unique(ShotCardIntentSchema,1,4),keywords:unique(Text(40),1,12),whenToUse:Text(800),steps:z.array(Text(600)).min(3).max(8),watchFor:z.array(Text(600)).min(1).max(5),cameraHints:z.strictObject({shotSizes:unique(Shot.shape.camera.shape.shot_size,1,3),angles:unique(Shot.shape.camera.shape.angle,1,3),movements:unique(Shot.shape.camera.shape.movement,1,3)})});
export const ShotCardSchema=z.strictObject({id:z.string().regex(/^[a-z][a-z0-9.-]{0,79}$(?![\s\S])/),title:Text(200),text:Text(10000),shot:ShotCardContentSchema});
export type ShotCard=z.infer<typeof ShotCardSchema>;
export const ShotCardPackPinSchema=z.strictObject({id:z.literal('shot-cards'),version:z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$(?![\s\S])/),digest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/)});
export const SHOT_CARD_QUERY_BYTES=4096,SHOT_CARD_PAGE_BYTES=524288;
export const ShotCardSearchQuerySchema=z.strictObject({query:z.string().max(128).refine(value=>value.isWellFormed()&&!value.includes('\0')),intent:ShotCardIntentSchema.nullable(),family:ShotCardContentSchema.shape.family.nullable(),pack:ShotCardPackPinSchema.nullable(),offset:z.int().min(0).max(100),limit:z.int().min(1).max(20)});
export type ShotCardSearchQuery=z.infer<typeof ShotCardSearchQuerySchema>;
export const ShotCardSearchPageSchema=z.strictObject({contractVersion:z.literal(1),projectKey:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),query:ShotCardSearchQuerySchema,pack:ShotCardPackPinSchema,totalCards:z.int().min(40).max(100),matchedCount:z.int().min(0).max(100),nextOffset:z.int().min(1).max(100).nullable(),items:z.array(z.strictObject({card:ShotCardSchema,score:z.int().nonnegative(),matchedTerms:z.array(Text(128)).max(256)})).max(20),provenance:z.literal('original'),meaning:z.literal('shot_method_advice_only'),qualityProof:z.literal('not_evaluated')});
export type ShotCardSearchPage=z.infer<typeof ShotCardSearchPageSchema>;
/** Public response binding, not evidence of artistic quality or a full release-content digest check. */
export function shotCardPageMatches(query:ShotCardSearchQuery,page:ShotCardSearchPage):boolean{
  if(JSON.stringify(query)!==JSON.stringify(page.query)||query.pack&&(query.pack.id!==page.pack.id||query.pack.version!==page.pack.version||query.pack.digest!==page.pack.digest)||page.items.length>query.limit||query.offset>page.matchedCount||new Set(page.items.map(row=>row.card.id)).size!==page.items.length)return false;
  if(page.items.some(row=>query.intent&&!row.card.shot.intents.includes(query.intent)||query.family&&row.card.shot.family!==query.family))return false;
  const end=query.offset+page.items.length;return end<=page.matchedCount&&(end<page.matchedCount?page.nextOffset===end&&page.items.length>0:page.nextOffset===null);
}
