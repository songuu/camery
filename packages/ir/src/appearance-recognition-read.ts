import {z} from 'zod';
import {AppearanceRecognitionSourceSchema,AppearanceRecognitionOutputSchema,AppearanceRecognitionBlockSchema} from './appearance-recognition.js';
import {AppearanceRecognitionTaskReferenceSchema} from './appearance-recognition-run.js';

export const APPEARANCE_RECOGNITION_READ_QUERY_BYTES=16_384,APPEARANCE_RECOGNITION_READ_BYTES=524_288;
const s=AppearanceRecognitionSourceSchema.shape,Context=s.context.shape,Hash=s.digest,Pin=Context.episode.pick({id:true,version:true}),count=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),positive=count.min(1),cursor=z.string().min(1).max(4096);
export const AppearanceRecognitionProgressQuerySchema=z.strictObject({reference:AppearanceRecognitionTaskReferenceSchema});
export type AppearanceRecognitionProgressQuery=z.infer<typeof AppearanceRecognitionProgressQuerySchema>;
const Selection={reference:AppearanceRecognitionTaskReferenceSchema,expectedGeneratedDigest:Hash};
export const AppearanceRecognitionResultQuerySchema=z.discriminatedUnion('section',[
  z.strictObject({...Selection,section:z.literal('observations'),cursor:cursor.optional(),limit:positive.max(50).optional()}),
  z.strictObject({...Selection,section:z.literal('coverage'),cursor:cursor.optional(),limit:positive.max(50).optional()}),
  z.strictObject({...Selection,section:z.literal('evidence'),observationId:AppearanceRecognitionOutputSchema.shape.observations.element.shape.id,evidenceIndex:count.max(15),cursor:cursor.optional(),limit:positive.min(2).max(8000).optional()}),
]);
export type AppearanceRecognitionResultQuery=z.infer<typeof AppearanceRecognitionResultQuerySchema>;
const StepStatus=z.enum(['not_recorded','running','waiting','completed','failed','unknown']),TaskStatus=z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled']),Usage=z.strictObject({tokens:count.nullable(),costMicros:count.nullable()});
const Source=z.strictObject({digest:Hash,contextDigest:Hash,projectId:Pin.shape.id,packageId:Pin.shape.id,snapshotRevision:positive,writeVersion:positive,episode:Context.episode,character:Context.character.omit({role:true}),currentState:z.literal('not_loaded')});
const Result=z.strictObject({generatedDigest:Hash,outputDigest:Hash,observationCount:count.max(512),sceneCoverageCount:positive.max(256),evidence:z.literal('stored_proposal_and_completed_journal'),reviewState:z.literal('not_loaded'),nativeAdoption:z.literal('not_loaded')});
export const AppearanceRecognitionProgressSchema=z.strictObject({contractVersion:z.literal(1),reference:AppearanceRecognitionTaskReferenceSchema,observedAt:z.iso.datetime({precision:3}),consistency:z.literal('task_locked_journal'),source:Source,
  task:z.strictObject({id:s.projectKey,status:TaskStatus,fence:count,attempts:count,workflowResult:z.enum(['awaiting_review','blocked']).nullable()}),
  steps:z.strictObject({allocation:StepStatus,bind:StepStatus,decision:StepStatus,persist:StepStatus}),
  decision:z.strictObject({state:z.enum(['response_recorded','error_recorded']),outcome:z.enum(['completed','not_applicable','not_sent','rejected']),code:z.string().regex(/^[A-Z_]{1,64}$(?![\s\S])/).nullable(),usage:Usage}).nullable(),
  result:Result.nullable(),budget:z.strictObject({state:z.enum(['held','settled']),currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),reserved:z.strictObject({steps:positive,tokens:count,costMicros:count}),actual:z.strictObject({steps:count,tokens:count,costMicros:count}).nullable(),evidence:z.literal('actual_ledger_row')}),reviewState:z.literal('not_loaded'),nativeAdoption:z.literal('not_loaded'),digest:Hash,
}).superRefine((value,ctx)=>{if((value.task.status==='succeeded')!==(value.task.workflowResult!==null)||(value.steps.decision==='completed')!==(value.decision!==null)||value.result&&value.decision?.state!=='response_recorded'||value.budget.state==='held'&&value.budget.actual!==null||value.budget.state==='settled'&&value.budget.actual===null)ctx.addIssue({code:'custom',message:'Actual task, completed journal and budget evidence'});});
export type AppearanceRecognitionProgress=z.infer<typeof AppearanceRecognitionProgressSchema>;
const Header=z.strictObject({contractVersion:z.literal(1),reference:AppearanceRecognitionTaskReferenceSchema,generatedDigest:Hash,outputDigest:Hash,source:Source,model:z.strictObject({evidence:z.enum(['live_model','synthetic_replay']),modelIdentity:z.string().min(1).max(200),callId:z.string().min(1).max(200),inputDigest:Hash,outputDigest:Hash,usage:z.strictObject({inputTokens:count.nullable(),outputTokens:count.nullable()})}),evidence:z.literal('stored_proposal_and_completed_journal'),readOnly:z.literal(true),reviewState:z.literal('not_loaded'),nativeAdoption:z.literal('not_loaded')});
const Page={total:count,nextCursor:cursor.nullable()};
export const AppearanceRecognitionResultPageSchema=z.discriminatedUnion('section',[
  Header.extend({...Page,section:z.literal('observations'),items:AppearanceRecognitionOutputSchema.shape.observations.max(50)}),
  Header.extend({...Page,section:z.literal('coverage'),items:z.array(AppearanceRecognitionOutputSchema.shape.coverage.element.extend({scene:Context.scenes.element.omit({characterIds:true})})).max(50)}),
  Header.extend({...Page,section:z.literal('evidence'),observationId:AppearanceRecognitionResultQuerySchema.options[2].shape.observationId,evidenceIndex:count.max(15),quote:AppearanceRecognitionOutputSchema.shape.observations.element.shape.evidence.element,block:z.strictObject({id:AppearanceRecognitionBlockSchema.shape.id,scene:Context.scenes.element.omit({characterIds:true}),source:AppearanceRecognitionBlockSchema.shape.source,speakerId:AppearanceRecognitionBlockSchema.shape.speakerId,lineKind:AppearanceRecognitionBlockSchema.shape.lineKind}),start:count,end:count,text:z.string().max(8000)}),
]).superRefine((value,ctx)=>{
  if(value.section==='evidence'){
    if(value.start>value.end||value.end>value.total||value.text.length!==value.end-value.start||!value.text.isWellFormed()||(value.end<value.total)!==(value.nextCursor!==null)||value.quote.blockId!==value.block.id||value.quote.start>=value.quote.end||value.quote.end>value.total||value.quote.quote.length!==value.quote.end-value.quote.start)ctx.addIssue({code:'custom',message:'Exact original UTF-16 evidence page'});
  }else if(value.total<value.items.length||value.nextCursor!==null&&value.items.length===0||value.section==='coverage'&&value.items.some(row=>row.sceneId!==row.scene.id))ctx.addIssue({code:'custom',message:'Complete result rows and coverage source'});
});
export type AppearanceRecognitionResultPage=z.infer<typeof AppearanceRecognitionResultPageSchema>;
