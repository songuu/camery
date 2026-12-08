import {z} from 'zod';
import {BlockingLayoutSchema,BlockingPointSchema,CameraPlacementSchema,BlockingPlanSchema,BLOCKING_LIMITS,BLOCKING_CONTEXT_BYTES,BLOCKING_PLAN_BYTES} from '@camery/ir/blocking-plan';
import {BlockingContextSchema,blockingContextMatches,createBlockingPlan} from '@camery/ir/blocking-context';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';
import {BlockingInspectorDraftSchema,blockingInspectorDirty} from './blocking-editor-inspector.js';

export const BLOCKING_DRAFT_BYTES=4_194_304;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
// A drag may temporarily make the axis or camera direction degenerate. Keep that editable state until explicit freezing.
const Layout=z.strictObject({floor:BlockingLayoutSchema.shape.floor,axis:z.strictObject({from:BlockingPointSchema,to:BlockingPointSchema}),performers:BlockingLayoutSchema.shape.performers,cameras:z.array(z.strictObject(CameraPlacementSchema.shape)).max(BLOCKING_LIMITS.cameras)})
  .refine(value=>new Set(value.performers.map(row=>row.character.id)).size===value.performers.length&&new Set(value.cameras.map(row=>row.id)).size===value.cameras.length&&[value.axis.from,value.axis.to,...value.performers.map(row=>row.position),...value.cameras.flatMap(row=>[row.position,row.lookAt])].every(point=>point.x<=value.floor.widthM&&point.y<=value.floor.depthM));
export const BlockingEditorDraftSchema=z.strictObject({floorInputs:z.strictObject({width:z.string().max(256),depth:z.string().max(256)}),layout:Layout.nullable(),sourceReuseAccepted:z.boolean(),character:z.union([z.literal(''),BlockingPlanSchema.shape.id]),cameraLabel:z.string().max(128),plan:BlockingPlanSchema.nullable()});
const EditorV3=BlockingEditorDraftSchema.extend({inspector:BlockingInspectorDraftSchema.nullable()});
export type BlockingEditorDraft=z.infer<typeof BlockingEditorDraftSchema>|z.infer<typeof EditorV3>;
const common={scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),id:BlockingPlanSchema.shape.id,actorId:BlockingPlanSchema.shape.id.nullable(),canWrite:z.boolean(),originalPlan:BlockingPlanSchema.nullable(),context:BlockingContextSchema};
const Draft=z.discriminatedUnion('schema',[
  z.strictObject({...common,schema:z.literal('camery.blocking-draft/local-v2'),editor:BlockingEditorDraftSchema}),
  z.strictObject({...common,schema:z.literal('camery.blocking-draft/local-v3'),editor:EditorV3}),
])
  .refine(value=>{const s=value.context.source,o=value.originalPlan;return value.scope.projectId===value.context.projectKey&&blockingContextMatches({expectedProjectId:s.projectId,expectedSnapshotRevision:s.snapshotRevision,expectedWriteVersion:s.writeVersion,scene:s.scene,director:s.director,sceneRoot:s.sceneRoot},value.context)&&(!o||o.id===value.id&&o.basedOn.projectId===s.projectId&&o.basedOn.packageId===s.packageId&&o.basedOn.scene.id===s.scene.id)&&(!!o||value.editor.sourceReuseAccepted)&&(value.editor.character===''||value.context.screenplay.characters.some(row=>row.id===value.editor.character));});
export type BlockingLocalDraft=z.infer<typeof Draft>;
export function captureBlockingDraft(input:unknown):BlockingLocalDraft{
  try{
    const value=Draft.parse(snapshotJson(input,BLOCKING_DRAFT_BYTES,65536));snapshotJson(value.context,BLOCKING_CONTEXT_BYTES,65536);if(value.originalPlan)snapshotJson(value.originalPlan,BLOCKING_PLAN_BYTES,65536);
    if(value.schema==='camery.blocking-draft/local-v3'&&value.editor.plan&&blockingInspectorDirty(value.editor.inspector))throw new ApiError('INVALID_REQUEST');
    const e=value.editor;if(e.plan){if(!e.sourceReuseAccepted||!e.layout)throw new ApiError('INVALID_REQUEST');if(value.originalPlan&&value.originalPlan.version>=Number.MAX_SAFE_INTEGER)throw new ApiError('INPUT_LIMIT');const expected={...createBlockingPlan({id:value.id,context:value.context,layout:e.layout}),version:value.originalPlan?value.originalPlan.version+1:1};if(!jsonEqual(e.plan,expected))throw new ApiError('INVALID_REQUEST');snapshotJson(e.plan,BLOCKING_PLAN_BYTES,65536);}
    freezeScreenplayPreparation(value);return value;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
}
export async function readBlockingDraft(bytes:Uint8Array):Promise<BlockingLocalDraft>{
  if(bytes.byteLength>BLOCKING_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}
  const value=captureBlockingDraft(input),{digest,...body}=value.context;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');return value;
}
export function exportBlockingDraft(input:BlockingLocalDraft){const value=captureBlockingDraft(input),url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`blocking-plan-${value.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
