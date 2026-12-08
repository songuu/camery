import {z} from 'zod';
import {AppearanceRecognitionSourceSchema,AppearanceRecognitionOutputSchema,type AppearanceRecognitionSource,type AppearanceRecognitionOutput} from './appearance-recognition.js';
import {AppearanceRecognitionTaskReferenceSchema} from './appearance-recognition-run.js';
import {matchAppearanceRecognitionEvidence} from './appearance-recognition-evidence.js';

export const APPEARANCE_REVIEW_COMMAND_BYTES=524_288,APPEARANCE_REVIEW_RECEIPT_BYTES=32_768;
const ref=AppearanceRecognitionTaskReferenceSchema.shape,Id=ref.runId,Hash=ref.runDigest,LocalId=AppearanceRecognitionOutputSchema.shape.observations.element.shape.id;
const Text=(max:number)=>z.string().min(1).max(max).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const Variant=z.strictObject({id:Id,label:Text(256),description:Text(4000),firstSceneId:Id,lastSceneId:Id,observationIds:z.array(LocalId).min(1).max(512)});
export const AppearanceRecognitionReviewCommandSchema=z.strictObject({reviewId:Id,reference:AppearanceRecognitionTaskReferenceSchema,expectedGeneratedDigest:Hash,
  decisions:z.array(z.strictObject({observationId:LocalId,state:z.enum(['accept','reject','needs_work']),reason:Text(500)})).max(512),
  coverageReview:z.strictObject({state:z.enum(['confirmed','needs_work']),reason:Text(500)}),variants:z.array(Variant).max(32),
}).refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=APPEARANCE_REVIEW_COMMAND_BYTES,{message:'Complete appearance review command byte limit'});
export type AppearanceRecognitionReviewCommand=z.infer<typeof AppearanceRecognitionReviewCommandSchema>;
const Counts=z.strictObject({observations:z.int().min(0).max(512),accepted:z.int().min(0).max(512),rejected:z.int().min(0).max(512),needsWork:z.int().min(0).max(512),variants:z.int().min(0).max(32)});
export const AppearanceRecognitionReviewPlanSchema=z.strictObject({contractVersion:z.literal(1),reviewId:Id,reference:AppearanceRecognitionTaskReferenceSchema,generatedDigest:Hash,sourceDigest:Hash,contextDigest:Hash,state:z.enum(['reviewed','needs_work']),counts:Counts,
  variants:z.array(Variant.extend({sceneIds:z.array(Id).min(1).max(256)})).max(32),nativeEffect:z.literal('not_requested'),mediaEffect:z.literal('not_requested'),
});
export type AppearanceRecognitionReviewPlan=z.infer<typeof AppearanceRecognitionReviewPlanSchema>;
export const AppearanceRecognitionReviewReceiptSchema=z.strictObject({contractVersion:z.literal(1),reviewId:Id,reference:AppearanceRecognitionTaskReferenceSchema,generatedDigest:Hash,sourceDigest:Hash,contextDigest:Hash,commandDigest:Hash,reviewDigest:Hash,reviewer:z.strictObject({subjectId:ref.subjectId,authorId:ref.authorId}),createdAt:z.iso.datetime({precision:3}),state:z.enum(['reviewed','needs_work']),counts:Counts,nativeEffect:z.literal('not_requested'),mediaEffect:z.literal('not_requested'),digest:Hash});
export type AppearanceRecognitionReviewReceipt=z.infer<typeof AppearanceRecognitionReviewReceiptSchema>;
export class AppearanceRecognitionReviewError extends Error{
  override readonly name='AppearanceRecognitionReviewError';
  constructor(readonly code:'INVALID_INPUT'|'CONFLICT'|'INCOMPLETE',readonly context:string){super(`Appearance recognition review ${code}: ${context}`);}
}
function fail(code:AppearanceRecognitionReviewError['code'],context:string):never{throw new AppearanceRecognitionReviewError(code,context);}

/** Pure human-plan compilation. The host must independently establish the actual saved result and human authority. */
export function compileAppearanceRecognitionReview(sourceInput:AppearanceRecognitionSource,outputInput:AppearanceRecognitionOutput,generatedDigest:string,commandInput:AppearanceRecognitionReviewCommand):AppearanceRecognitionReviewPlan{
  const s=AppearanceRecognitionSourceSchema.safeParse(sourceInput),o=AppearanceRecognitionOutputSchema.safeParse(outputInput),c=AppearanceRecognitionReviewCommandSchema.safeParse(commandInput);if(!s.success||!o.success||!c.success||!Hash.safeParse(generatedDigest).success)fail('INVALID_INPUT','complete source, output and review');
  const source=s.data,command=c.data,ref=command.reference,context=source.context,output=matchAppearanceRecognitionEvidence(context,source.contextDigest,o.data);
  if(command.expectedGeneratedDigest!==generatedDigest||ref.tenantId!==source.tenantId||ref.projectKey!==source.projectKey||ref.subjectId!==source.subjectId||ref.nativeTenantId!==source.nativeTenantId||ref.nativeProjectId!==context.projectId)fail('CONFLICT','original result and source scope');
  const observations=new Map(output.observations.map(row=>[row.id,row])),decisions=new Map(command.decisions.map(row=>[row.observationId,row]));
  if(decisions.size!==command.decisions.length||decisions.size!==observations.size||command.decisions.some(row=>!observations.has(row.observationId)))fail('INCOMPLETE','exactly one human decision for every original observation');
  const occupied=new Set<string>(),assigned=new Set<string>(),ids=new Set<string>(),scenes=context.scenes;
  const variants=command.variants.map(variant=>{
    if(ids.has(variant.id)||variant.id===command.reviewId)fail('CONFLICT','distinct proposed variant identities');ids.add(variant.id);
    const first=scenes.findIndex(scene=>scene.id===variant.firstSceneId),last=scenes.findIndex(scene=>scene.id===variant.lastSceneId);if(first<0||last<first)fail('INVALID_INPUT','ordered contiguous original scene range');
    const sceneIds=scenes.slice(first,last+1).map(scene=>scene.id),range=new Set(sceneIds);if(sceneIds.some(id=>occupied.has(id)))fail('CONFLICT','proposed variants cannot overlap within one human review');for(const id of sceneIds)occupied.add(id);
    for(const id of variant.observationIds){const observation=observations.get(id);if(!observation||decisions.get(id)?.state!=='accept'||assigned.has(id)||!range.has(observation.sceneId))fail('INCOMPLETE','accepted original observations must belong to exactly one containing variant');assigned.add(id);}
    return {...variant,sceneIds};
  });
  const accepted=command.decisions.filter(row=>row.state==='accept').length,rejected=command.decisions.filter(row=>row.state==='reject').length,needsWork=command.decisions.length-accepted-rejected;
  if(assigned.size!==accepted)fail('INCOMPLETE','every accepted observation needs one explicit variant plan');
  return AppearanceRecognitionReviewPlanSchema.parse({contractVersion:1,reviewId:command.reviewId,reference:command.reference,generatedDigest,sourceDigest:source.digest,contextDigest:source.contextDigest,state:needsWork>0||command.coverageReview.state==='needs_work'?'needs_work':'reviewed',counts:{observations:observations.size,accepted,rejected,needsWork,variants:variants.length},variants,nativeEffect:'not_requested',mediaEffect:'not_requested'});
}
