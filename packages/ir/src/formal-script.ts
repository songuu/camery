import {z} from 'zod';
import {StableId,DialogueLine,ContinuityLedgerSchema} from './schema';
import {IntakeIdSchema} from './trend-intake';
import {WorkbenchExpectationSchema,WorkbenchStateSchema} from './workbench';

const positive=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),cursor=z.string().min(1).max(4096);
const ref={id:StableId,version:positive},pagination={cursor:cursor.optional(),limit:positive.max(50).optional()};
export const FormalScriptSourceSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,projectId:StableId,packageId:StableId,schemaVersion:WorkbenchStateSchema.shape.schemaVersion,snapshotRevision:positive,writeVersion:positive});
export const FormalScriptCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),readOnly:z.literal(true)});
export const FormalScriptCatalogQuerySchema=WorkbenchExpectationSchema.extend({collection:z.enum(['episodes','scenes','beats','lines','continuity_snapshots']),episodeId:StableId.optional(),sceneId:StableId.optional(),speakerId:StableId.optional(),...pagination})
  .refine(value=>value.collection==='episodes'?!value.episodeId&&!value.sceneId&&!value.speakerId:!!value.episodeId&&(!value.sceneId||['beats','lines'].includes(value.collection))&&(!value.speakerId||value.collection==='lines'),{message:'Catalog selectors must match their native collection'});
export type FormalScriptCatalogQuery=z.infer<typeof FormalScriptCatalogQuerySchema>;
export const FormalScriptEpisodeQuerySchema=WorkbenchExpectationSchema.extend({episodeId:StableId});
export type FormalScriptEpisodeQuery=z.infer<typeof FormalScriptEpisodeQuerySchema>;
const dependencyState=z.enum(['current','changed','missing']);
export const FormalScriptLedgerHeaderSchema=z.strictObject({...ref,episodeId:StableId,recordedSnapshotRevision:positive,dependencyCount:count,dependenciesState:dependencyState,counts:z.strictObject({facts:count,knowledge:count,characters:count,threads:count}),adoptionProof:z.literal('not_loaded')});
const headers={
  episodes:z.strictObject({...ref,title:z.string(),orderKey:z.string(),targetSeconds:z.number().positive(),sceneCount:count,lineCount:count,ledgerCount:count}),
  scenes:z.strictObject({...ref,episodeId:StableId,title:z.string(),orderKey:z.string(),locationId:StableId.nullable(),locationName:z.string().nullable(),beatCount:count,lineCount:count,textLength:count,startStateLength:count,endStateLength:count}),
  beats:z.strictObject({...ref,sceneId:StableId,orderKey:z.string(),kind:z.enum(['action','dialogue','narration']),required:z.boolean(),summaryLength:count,lineCount:count}),
  lines:z.strictObject({...ref,sceneId:StableId,beatId:StableId,orderKey:z.string(),speaker:z.strictObject({...ref,name:z.string()}),kind:DialogueLine.shape.kind,locked:z.boolean(),textLength:count,deliveryLength:count,onlyRenditionIds:z.array(StableId).nullable()}),
  continuity_snapshots:FormalScriptLedgerHeaderSchema,
};
const page={...FormalScriptSourceSchema.shape,total:count,nextCursor:cursor.nullable()};
export const FormalScriptEpisodeSchema=z.strictObject({...FormalScriptSourceSchema.shape,episode:headers.episodes});
export type FormalScriptEpisode=z.infer<typeof FormalScriptEpisodeSchema>;
const catalogPage={...page,episodeId:StableId.nullable(),sceneId:StableId.nullable(),speakerId:StableId.nullable()};
export const FormalScriptCatalogPageSchema=z.discriminatedUnion('collection',[
  z.strictObject({...catalogPage,collection:z.literal('episodes'),items:z.array(headers.episodes).max(50)}),
  z.strictObject({...catalogPage,collection:z.literal('scenes'),items:z.array(headers.scenes).max(50)}),
  z.strictObject({...catalogPage,collection:z.literal('beats'),items:z.array(headers.beats).max(50)}),
  z.strictObject({...catalogPage,collection:z.literal('lines'),items:z.array(headers.lines).max(50)}),
  z.strictObject({...catalogPage,collection:z.literal('continuity_snapshots'),items:z.array(headers.continuity_snapshots).max(50)}),
]);
export type FormalScriptCatalogPage=z.infer<typeof FormalScriptCatalogPageSchema>;
export const FormalScriptTextQuerySchema=WorkbenchExpectationSchema.extend({episodeId:StableId,collection:z.enum(['scenes','beats','lines']),objectId:StableId,objectVersion:positive,field:z.enum(['script_text','start_state','end_state','summary','text','delivery']),cursor:cursor.optional(),limit:positive.min(2).max(8000).optional()})
  .refine(value=>value.collection==='scenes'?['script_text','start_state','end_state'].includes(value.field):value.collection==='beats'?value.field==='summary':['text','delivery'].includes(value.field),{message:'Only native script text fields are readable'});
export type FormalScriptTextQuery=z.infer<typeof FormalScriptTextQuerySchema>;
export const FormalScriptTextPageSchema=z.strictObject({...FormalScriptSourceSchema.shape,episodeId:StableId,collection:z.enum(['scenes','beats','lines']),objectId:StableId,objectVersion:positive,field:FormalScriptTextQuerySchema.shape.field,total:count,start:count,end:count,text:z.string().max(8000),nextCursor:cursor.nullable()})
  .refine(value=>value.start<=value.end&&value.end<=value.total&&value.text.length===value.end-value.start&&(value.end<value.total)===(value.nextCursor!==null),{message:'UTF-16 text range and continuation must be complete'});
export type FormalScriptTextPage=z.infer<typeof FormalScriptTextPageSchema>;
export const FormalScriptLedgerQuerySchema=WorkbenchExpectationSchema.extend({episodeId:StableId,snapshotId:StableId,snapshotVersion:positive,section:z.enum(['facts','knowledge','characters','threads','dependencies']),...pagination});
export type FormalScriptLedgerQuery=z.infer<typeof FormalScriptLedgerQuerySchema>;
const ledgerPage={...page,episodeId:StableId,snapshotId:StableId,snapshotVersion:positive,dependenciesState:dependencyState,adoptionProof:z.literal('not_loaded')};
const dependency=z.strictObject({id:StableId,version:positive,currentVersion:positive.nullable(),state:dependencyState});
export const FormalScriptLedgerPageSchema=z.discriminatedUnion('section',[
  z.strictObject({...ledgerPage,section:z.literal('facts'),items:ContinuityLedgerSchema.shape.facts.max(50)}),
  z.strictObject({...ledgerPage,section:z.literal('knowledge'),items:ContinuityLedgerSchema.shape.knowledge.max(50)}),
  z.strictObject({...ledgerPage,section:z.literal('characters'),items:ContinuityLedgerSchema.shape.characters.max(50)}),
  z.strictObject({...ledgerPage,section:z.literal('threads'),items:ContinuityLedgerSchema.shape.threads.max(50)}),
  z.strictObject({...ledgerPage,section:z.literal('dependencies'),items:z.array(dependency).max(50)}),
]);
export type FormalScriptLedgerPage=z.infer<typeof FormalScriptLedgerPageSchema>;
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const FormalScriptExportQuerySchema=FormalScriptEpisodeQuerySchema.extend({episodeVersion:positive,format:z.enum(['utf8_txt','utf8_csv']).optional()});
export type FormalScriptExportQuery=z.infer<typeof FormalScriptExportQuerySchema>;
export const FormalScriptExportHeaderSchema=z.strictObject({...FormalScriptSourceSchema.shape,tenantId:IntakeIdSchema,subjectId:IntakeIdSchema,kind:z.enum(['native_episode_text_snapshot','native_episode_line_book_snapshot']),format:z.enum(['utf8_txt','utf8_csv']),episode:headers.episodes,beatCount:count,lockedLineCount:count,byteLength:positive.max(8388608),digest:hash,sourceStatus:z.literal('native_snapshot_read'),adoptionProof:z.literal('not_loaded'),handoffProof:z.literal('not_loaded'),timingMeasured:z.literal(false),readOnly:z.literal(true)}).refine(value=>value.lockedLineCount<=value.episode.lineCount&&(value.format==='utf8_csv'?value.kind==='native_episode_line_book_snapshot':value.kind==='native_episode_text_snapshot'));
export type FormalScriptExportHeader=z.infer<typeof FormalScriptExportHeaderSchema>;
export const FormalScriptExportValueQuerySchema=FormalScriptExportQuerySchema.extend({expectedDigest:hash,expectedByteLength:positive.max(8388608),cursor:cursor.optional()});
export type FormalScriptExportValueQuery=z.infer<typeof FormalScriptExportValueQuerySchema>;
export const FormalScriptExportValuePageSchema=z.strictObject({...FormalScriptSourceSchema.shape,tenantId:IntakeIdSchema,subjectId:IntakeIdSchema,episodeId:StableId,episodeVersion:positive,digest:hash,total:positive.max(8388608),offset:count,data:z.string().min(1).max(349526).regex(/^[A-Za-z0-9_-]+$(?![\s\S])/),nextCursor:cursor.nullable()}).refine(value=>value.data.length%4!==1&&Math.floor(value.data.length*3/4)>0&&Math.floor(value.data.length*3/4)<=262144&&value.offset+Math.floor(value.data.length*3/4)<=value.total&&(value.nextCursor!==null)===(value.offset+Math.floor(value.data.length*3/4)<value.total));
export type FormalScriptExportValuePage=z.infer<typeof FormalScriptExportValuePageSchema>;
