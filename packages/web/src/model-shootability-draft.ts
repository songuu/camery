import {z} from 'zod';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {ModeCapabilityCatalogSchema,ModelShootabilityQuerySchema,ModelShootabilityReportSchema,modelShootabilityReportMatches,type ModeCapabilityCatalog,type ModelShootabilityQuery,type ModelShootabilityReport} from '@camery/ir/model-shootability';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {StoryboardSourceRowSchema,sourcePin,STORYBOARD_SOURCE_BYTES} from './storyboard-editor-data.js';
import {freezeScreenplayPreparation,screenplayPreparationHash} from './screenplay-prepare-pending.js';
import {ApiError} from './api.js';

export const MODEL_ASSESSMENT_DRAFT_BYTES=6291456;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Raw=z.string().max(256).refine(value=>value.isWellFormed()&&!value.includes('\0'));
export const ModelAssessmentFormSchema=z.strictObject({layer:z.enum(['keyframe','video']),modeKey:z.string().max(131072).refine(value=>value.isWellFormed()&&!value.includes('\0')),segmentPin:Raw,width:Raw,height:Raw,nativeAudio:z.boolean(),lipsync:z.boolean(),inputs:z.array(z.strictObject({id:Key,assetPin:Raw,slot:Raw,role:z.enum(['reference','first_frame','last_frame'])})).max(64)})
  .refine(value=>new Set(value.inputs.map(row=>row.id)).size===value.inputs.length);
export type ModelAssessmentForm=z.infer<typeof ModelAssessmentFormSchema>;
export const emptyModelAssessmentForm=():ModelAssessmentForm=>({layer:'keyframe',modeKey:'',segmentPin:'',width:'',height:'',nativeAudio:false,lipsync:false,inputs:[]});
const Body=z.strictObject({scope:z.strictObject({tenantId:Key,userId:Key,projectId:Key}),head:WorkbenchStateSchema,shot:NativeShotSchema,catalog:ModeCapabilityCatalogSchema.nullable(),bank:z.array(StoryboardSourceRowSchema).max(1000),pages:z.partialRecord(z.enum(['segments','assets']),z.strictObject({total:z.int().nonnegative(),nextCursor:z.string().max(4096).nullable()})),form:ModelAssessmentFormSchema,report:ModelShootabilityReportSchema.nullable(),reportBasis:z.string().max(262144).nullable()})
  .refine(value=>value.head.schemaVersion==='0.9.0-draft'&&value.head.projectKey===value.scope.projectId&&(!value.catalog||value.catalog.projectKey===value.scope.projectId)&&value.bank.every(row=>row.collection==='segments'||row.collection==='assets')&&new Set(value.bank.map(row=>row.value.id)).size===value.bank.length&&(!value.report||value.report.source.projectKey===value.scope.projectId&&value.report.source.projectId===value.head.projectId&&value.report.source.snapshotRevision===value.head.snapshotRevision&&value.report.source.writeVersion===value.head.writeVersion&&value.report.query.shot.id===value.shot.id&&value.report.query.shot.version===value.shot.version&&jsonEqual(value.report.source.shots.find(row=>row.id===value.shot.id),value.shot)&&modelShootabilityReportMatches(value.report.query,value.report)),{message:'Same scoped original assessment baseline; a report retains its own frozen query'});
export type ModelAssessmentDraft=z.infer<typeof Body>;
const fileSchema='camery.model-assessment-draft/local-v1' as const;
const File=z.strictObject({schema:z.literal(fileSchema),draft:Body});
const captures=new WeakMap<ModelAssessmentDraft,{total:number;form:number}>();
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).byteLength;
function boundary(problem:unknown):never{if(problem instanceof ApiError)throw problem;throw new ApiError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');}
export function captureModelAssessmentDraft(input:unknown):ModelAssessmentDraft{
  try{
    if(input!==null&&typeof input==='object'&&captures.has(input as ModelAssessmentDraft))return input as ModelAssessmentDraft;
    const value=Body.parse(snapshotJson(input,MODEL_ASSESSMENT_DRAFT_BYTES,65536));snapshotJson(value.shot,262144,65536);snapshotJson(value.catalog,524288,65536);snapshotJson(value.bank,STORYBOARD_SOURCE_BYTES,65536);snapshotJson(value.report,3145728,65536);
    const total=bytes({schema:fileSchema,draft:value});if(total>MODEL_ASSESSMENT_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');
    freezeScreenplayPreparation(value);captures.set(value,{total,form:bytes(value.form)});return value;
  }catch(problem){return boundary(problem);}
}
/** Only frozen owned captures can reuse the exact file budget; typing never copies source/report bodies. */
export function replaceModelAssessmentForm(input:ModelAssessmentDraft,next:ModelAssessmentForm):ModelAssessmentDraft{
  try{
    const value=captureModelAssessmentDraft(input),form=ModelAssessmentFormSchema.parse(snapshotJson(next,MODEL_ASSESSMENT_DRAFT_BYTES,65536)),prior=captures.get(value)!,formBytes=bytes(form),total=prior.total-prior.form+formBytes;
    if(total>MODEL_ASSESSMENT_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');freezeScreenplayPreparation(form);
    const draft=Object.freeze({...value,form});captures.set(draft,{total,form:formBytes});return draft;
  }catch(problem){return boundary(problem);}
}
export const modelModeKey=(mode:ModeCapabilityCatalog['entries'][number]['mode']['pin'])=>JSON.stringify([mode.id,mode.version,mode.digest]);
export const modelAssessmentBasis=(value:ModelAssessmentDraft)=>JSON.stringify([value.head.projectId,value.head.snapshotRevision,value.head.writeVersion,value.catalog?.deploymentDigest??null,value.form]);
export function selectedAssessmentMode(value:ModelAssessmentDraft){return value.catalog?.entries.find(row=>modelModeKey(row.mode.pin)===value.form.modeKey)??null;}
export function assessmentAssets(value:ModelAssessmentDraft){
  const rows=new Map<string,{pin:{id:string;version:number};label:string}>();for(const row of value.bank)if(row.collection==='assets'&&row.value.media_type==='image')rows.set(sourcePin(row.value),{pin:{id:row.value.id,version:row.value.version},label:`${row.value.description} · ${row.value.status} · v${row.value.version} · ${row.value.id}`});
  const ref=value.shot.blocking?.reference;if(ref&&ref.kind!=='none'){const pin={id:ref.asset.assetId,version:ref.asset.assetVersion};if(!rows.has(sourcePin(pin)))rows.set(sourcePin(pin),{pin,label:`原镜已采用场景图片 · v${pin.version} · ${pin.id}`});}return [...rows.values()];
}
function dimension(text:string){if(!/^[1-9]\d*$/.test(text.trim())||!Number.isSafeInteger(Number(text)))throw new ApiError('INVALID_REQUEST');return Number(text);}
export function compileModelAssessment(value:ModelAssessmentDraft):ModelShootabilityQuery{
  const form=value.form,mode=selectedAssessmentMode(value),catalog=value.catalog;if(!mode||!catalog?.available||!catalog.deploymentDigest)throw new ApiError('INVALID_REQUEST');const segment=value.bank.find(row=>row.collection==='segments'&&sourcePin(row.value)===form.segmentPin),assets=assessmentAssets(value);
  if(form.segmentPin&&segment?.collection!=='segments')throw new ApiError('INVALID_REQUEST');
  const inputs=form.inputs.map(row=>{const asset=assets.find(value=>sourcePin(value.pin)===row.assetPin);if(!asset)throw new ApiError('INVALID_REQUEST');return {role:row.role,slot:row.slot,asset:asset.pin};});
  const resolution=form.width===''&&form.height===''?null:{width:dimension(form.width),height:dimension(form.height)},parsed=ModelShootabilityQuerySchema.safeParse({expectedProjectId:value.head.projectId,expectedSnapshotRevision:value.head.snapshotRevision,expectedWriteVersion:value.head.writeVersion,expectedModeCatalogDigest:catalog.deploymentDigest,shot:{id:value.shot.id,version:value.shot.version},segment:segment?{id:segment.value.id,version:segment.value.version}:null,mode:mode.mode.pin,layer:form.layer,resolution,inputs,nativeAudio:form.nativeAudio,lipsync:form.lipsync});if(!parsed.success)throw new ApiError('INVALID_REQUEST');return parsed.data;
}
export function captureAssessmentResult(value:ModelAssessmentDraft,report:ModelShootabilityReport):ModelAssessmentDraft{
  const query=compileModelAssessment(value),mode=selectedAssessmentMode(value)!;if(!modelShootabilityReportMatches(query,report)||report.source.projectKey!==value.scope.projectId||!jsonEqual(report.source.shots.find(row=>row.id===value.shot.id),value.shot)||!jsonEqual(report.mode,mode.mode))throw new ApiError('BAD_RESPONSE');
  if(query.segment){const segment=value.bank.find(row=>row.collection==='segments'&&sourcePin(row.value)===sourcePin(query.segment!));if(!segment||!jsonEqual(segment.value,report.source.segment))throw new ApiError('BAD_RESPONSE');}
  for(const [index,row] of query.inputs.entries()){
    const known=value.bank.find(item=>item.collection==='assets'&&sourcePin(item.value)===sourcePin(row.asset)),actual=report.source.inputAssets[index]!;if(known?.collection==='assets'&&(known.value.status!==actual.status||known.value.media_type!==actual.mediaType||(known.value.status==='ready'?known.value.file.sha256:null)!==actual.sha256))throw new ApiError('BAD_RESPONSE');
    const scene=value.shot.blocking?.reference;if(scene&&scene.kind!=='none'&&scene.asset.assetId===row.asset.id&&scene.asset.assetVersion===row.asset.version&&scene.asset.sha256!==actual.sha256)throw new ApiError('BAD_RESPONSE');
  }
  return captureModelAssessmentDraft({...value,report,reportBasis:modelAssessmentBasis(value)});
}
export async function readModelAssessmentDraft(bytes:Uint8Array){if(bytes.byteLength>MODEL_ASSESSMENT_DRAFT_BYTES)throw new ApiError('INPUT_LIMIT');let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}let draft:ModelAssessmentDraft;try{draft=captureModelAssessmentDraft(File.parse(snapshotJson(input,MODEL_ASSESSMENT_DRAFT_BYTES,65536)).draft);}catch(problem){return boundary(problem);}if(draft.report){const {digest,...body}=draft.report;let actual:string;try{actual=await screenplayPreparationHash(body);}catch{throw new ApiError('HASH_FAILED');}if(actual!==digest)throw new ApiError('INVALID_REQUEST');}return draft;}
export function exportModelAssessmentDraft(input:ModelAssessmentDraft){const draft=captureModelAssessmentDraft(input);let file:unknown;try{file=snapshotJson({schema:fileSchema,draft},MODEL_ASSESSMENT_DRAFT_BYTES,65536);}catch{throw new ApiError('INPUT_LIMIT');}const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`model-assessment-${draft.shot.id}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
