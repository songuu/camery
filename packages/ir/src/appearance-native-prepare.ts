import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {WorkbenchExpectationSchema} from './workbench.js';
import {StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {AnchorNativePreparationError} from './anchor-native-prepare.js';
import {AppearanceRecognitionSourceSchema,type AppearanceRecognitionSource} from './appearance-recognition.js';
import {AppearanceRecognitionTaskReferenceSchema} from './appearance-recognition-run.js';
import {AppearanceRecognitionReviewPlanSchema,type AppearanceRecognitionReviewPlan} from './appearance-recognition-review.js';
import {projectAppearanceRecognitionContext} from './appearance-recognition-context.js';
import {validatePackage} from './validate.js';

export const APPEARANCE_NATIVE_COMMAND_BYTES=16_384,APPEARANCE_NATIVE_EVIDENCE_BYTES=32_768,APPEARANCE_NATIVE_REQUEST_BYTES=524_288;
const Hash=AppearanceRecognitionTaskReferenceSchema.shape.runDigest,ApplicationId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export const AppearanceNativePrepareCommandSchema=WorkbenchExpectationSchema.extend({applicationId:ApplicationId,reference:AppearanceRecognitionTaskReferenceSchema,reviewId:StableId,expectedReviewDigest:Hash,expectedProjectId:StableId});
export type AppearanceNativePrepareCommand=z.infer<typeof AppearanceNativePrepareCommandSchema>;
export const AppearanceNativeEvidenceSchema=z.strictObject({contractVersion:z.literal(1),command:AppearanceNativePrepareCommandSchema,reviewRecordDigest:Hash,basePackageDigest:Hash});
export type AppearanceNativeEvidence=z.infer<typeof AppearanceNativeEvidenceSchema>;
export const AppearanceNativeIdentitiesSchema=z.strictObject({changeId:StableId,operationIds:z.array(StableId).min(1).max(32)});
export type AppearanceNativeIdentities=z.infer<typeof AppearanceNativeIdentitiesSchema>;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function fail(code:AnchorNativePreparationError['code'],context:string):never{throw new AnchorNativePreparationError(code,'appearance human review '+context);}
function parsed<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{const result=schema.safeParse(input);if(!result.success)fail('INVALID_INPUT','complete trusted preparation input');return result.data;}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}

/** Re-project the whole consumed scope, including membership additions absent from an old positive readSet. */
export function assertAppearanceNativeSource(headInput:unknown,sourceInput:AppearanceRecognitionSource):void{
  const head=parsed(StoryboardPackageV09,headInput),source=parsed(AppearanceRecognitionSourceSchema,sourceInput);
  if(head.revision.status!=='adopted'||head.project.id!==source.context.projectId||head.package_id!==source.context.packageId)fail('STALE_SOURCE','original adopted project/package');
  let current:ReturnType<typeof projectAppearanceRecognitionContext>;
  try{current=projectAppearanceRecognitionContext(head,{...source.command,expectedSnapshotRevision:head.revision.number});}catch{fail('STALE_SOURCE','complete original script scope no longer exists');}
  // An unrelated global revision or adjacent schema upgrade does not rewrite the original consumed script.
  if(!same({...current,schemaVersion:source.context.schemaVersion,snapshotRevision:source.context.snapshotRevision},source.context))fail('STALE_SOURCE','complete original script text, membership and appearance inventory changed');
}

/** Pure all-variants candidate. Host establishes the actual immutable reviewed result; this neither saves nor adopts. */
export function prepareNativeAppearanceReview(input:{head:unknown;source:AppearanceRecognitionSource;plan:AppearanceRecognitionReviewPlan;command:AppearanceNativePrepareCommand;identities:AppearanceNativeIdentities;authorId:string}){
  const head=parsed(StoryboardPackageV09,input.head),source=parsed(AppearanceRecognitionSourceSchema,input.source),plan=parsed(AppearanceRecognitionReviewPlanSchema,input.plan),command=parsed(AppearanceNativePrepareCommandSchema,input.command),ids=parsed(AppearanceNativeIdentitiesSchema,input.identities),authorId=parsed(StableId,input.authorId),reference=command.reference;
  if(head.revision.status!=='adopted'||head.project.id!==command.expectedProjectId||head.project.id!==reference.nativeProjectId||head.revision.number!==command.expectedSnapshotRevision||authorId!==reference.authorId||!same(plan.reference,reference)||plan.reviewId!==command.reviewId||plan.sourceDigest!==source.digest||plan.contextDigest!==source.contextDigest||plan.state!=='reviewed'||plan.counts.needsWork!==0||plan.variants.length===0||plan.counts.variants!==plan.variants.length||ids.operationIds.length!==plan.variants.length)fail('CONFLICT','complete reviewed original and explicit native baseline');
  assertAppearanceNativeSource(head,source);
  if(reference.tenantId!==source.tenantId||reference.projectKey!==source.projectKey||reference.subjectId!==source.subjectId||reference.nativeTenantId!==source.nativeTenantId)fail('CONFLICT','original business/native source owner');
  const occupied=new Set<string>([head.package_id,head.project.id]);for(const rows of Object.values(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);
  const fresh=[ids.changeId,...ids.operationIds,...plan.variants.map(variant=>variant.id)];if(new Set(fresh).size!==fresh.length||fresh.some(id=>occupied.has(id)))fail('CONFLICT','fresh complete appearance and operation identities');
  if(head.revision.number>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','native revision limit');
  const values=plan.variants.map(variant=>({id:variant.id,version:1,character_id:source.context.character.id,label:variant.label,description:variant.description,scene_ids:[...variant.sceneIds],reference_asset_ref_ids:[]})),preview=structuredClone(head);preview.appearances.push(...values);preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};
  if(!validatePackage(preview).valid)fail('INVALID_GRAPH','complete appearance proposal');
  const request=parsed(ChangeSetV09,{schema_version:'0.9.0-draft',id:ids.changeId,base_revision:head.revision.number,author:{kind:'user',id:authorId},status:'candidate',base_revisions:source.context.readSet.map(pin=>({...pin})),ops:values.map((value,index)=>({op:'add',op_id:ids.operationIds[index]!,collection:'appearances',value}))});
  if(new TextEncoder().encode(JSON.stringify(request)).byteLength>APPEARANCE_NATIVE_REQUEST_BYTES)fail('INPUT_LIMIT','complete native appearance request exceeds existing candidate budget');
  const result={request,preview,meaning:'完整人审计划对应的正式造型候选，图片引用为空；尚未提交、采用或生成媒体。'};freeze(result);return result;
}
