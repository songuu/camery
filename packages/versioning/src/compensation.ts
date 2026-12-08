import {StableId} from '@camery/ir';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {WorkbenchCompensationPlanSchema,WorkbenchCompensationEditSchema,type WorkbenchCompensationPlan,type WorkbenchCompensationItem,type WorkbenchCompensationValue} from '@camery/ir/workbench-compensation';
import {VersioningError} from './errors.js';
import {changedFields,jsonSignature,overlapsField} from './objects.js';
import type {VersionState} from './types.js';

const paths={displayNo:'display_no',visualPurpose:'visual_purpose',action:'action',plannedSeconds:'duration.planned',continuityBreak:'continuity_break',productionTier:'production_tier',orderKey:'order_key'} as const;
type Field=keyof typeof paths;
type NativeShot=ReturnType<typeof NativeShotSchema.parse>;
function value(shot:NativeShot,field:Field):WorkbenchCompensationValue{
  if(field==='plannedSeconds')return {present:true,value:shot.duration.planned};
  const key=paths[field] as Exclude<typeof paths[Field],'duration.planned'>;
  return Object.hasOwn(shot,key)?{present:true,value:shot[key]!}:{present:false};
}
const equal=(left:unknown,right:unknown)=>jsonSignature(left)===jsonSignature(right);

/** Reads owned immutable adopted revisions, never a client after-value or the whole old snapshot. Does not mutate any state. */
export function previewShotFieldCompensation(state:VersionState,originalChangeId:string,writeVersion:number):WorkbenchCompensationPlan{
  if(!StableId.safeParse(originalChangeId).success||!Number.isSafeInteger(writeVersion)||writeVersion<1)throw new VersioningError('INVALID_INPUT','/compensation','An original change and write version are required');
  const original=state.changes.filter(row=>row.request.id===originalChangeId);
  if(original.length!==1)throw new VersioningError(original.length?'UNDO_HISTORY_INVALID':'MISSING_CHANGE','/originalChangeId','Original change must be unique in this project');
  const change=original[0]!;if(change.status!=='adopted')throw new VersioningError('UNDO_NOT_ADOPTED','/originalChangeId','Only an adopted change can have a compensation preview');
  if(change.request.ops.length>500)throw new VersioningError('INPUT_LIMIT','/originalChangeId','Complete original operation diagnostics exceed the preview boundary');
  const records=state.adoptions.filter(row=>row.change_set_id===originalChangeId),adoption=records.length===1?records[0]!:null;
  const plan:WorkbenchCompensationPlan={version:1,projectId:state.head.project.id,packageId:state.head.package_id,originalChangeId,snapshotRevision:state.head.revision.number,writeVersion,adoption:adoption?structuredClone(adoption):null,state:'nothing_to_compensate',items:[],manualRepair:[],coverage:'original_change_only',externalEffects:'excluded',meaning:'conditional_compensation_preview_only'};
  const manual=(reason:WorkbenchCompensationPlan['manualRepair'][number]['reason'],fields:string[]=[])=>{
    plan.state='manual_repair_required';plan.items=[];plan.manualRepair=change.request.ops.map(op=>({operationId:op.op_id,code:'UNDO_REQUIRES_MANUAL_REPAIR',reason,paths:[...fields]}));return WorkbenchCompensationPlanSchema.parse(plan);
  };
  if(state.head.schema_version!=='0.9.0-draft'||change.request.schema_version!=='0.9.0-draft')return manual('UNSUPPORTED_SCHEMA');
  if(!adoption||adoption.to_revision!==adoption.from_revision+1||adoption.to_revision>state.head.revision.number)return manual('ORIGINAL_HISTORY_UNAVAILABLE');
  const ops=change.request.ops;
  if(!ops.length||ops.length>128||ops.some(op=>op.op!=='replace'||op.collection!=='shots'))return manual('UNSUPPORTED_OPERATION');
  const targets=ops.flatMap(op=>op.op==='replace'?[op.target]:[]);if(new Set(targets).size!==targets.length)return manual('AMBIGUOUS_TARGET');
  const adoptedRows=state.revisions.filter(row=>row.change_set_id===originalChangeId&&row.snapshot_revision===adoption.to_revision);
  if(adoptedRows.length!==targets.length||adoptedRows.some(row=>row.collection!=='shots'||!targets.includes(row.object_id)))return manual('ORIGINAL_HISTORY_UNAVAILABLE');
  for(const op of ops){
    if(op.op!=='replace')return manual('UNSUPPORTED_OPERATION');
    const owned=adoptedRows.filter(row=>row.object_id===op.target),afterRow=owned[0];
    if(owned.length!==1||!afterRow||afterRow.parent_version===null||!afterRow.value)return manual('ORIGINAL_HISTORY_UNAVAILABLE');
    const parents=state.revisions.filter(row=>row.collection==='shots'&&row.object_id===op.target&&row.version===afterRow.parent_version&&row.snapshot_revision<=adoption.from_revision),beforeRow=parents[0];
    if(parents.length!==1||!beforeRow?.value)return manual('ORIGINAL_HISTORY_UNAVAILABLE');
    const before=NativeShotSchema.safeParse(beforeRow.value),after=NativeShotSchema.safeParse(afterRow.value);
    if(!before.success||!after.success||before.data.id!==op.target||after.data.id!==op.target||before.data.version!==beforeRow.version||after.data.version!==afterRow.version||after.data.version!==before.data.version+1||!change.request.base_revisions.some(pin=>pin.id===op.target&&pin.version===before.data.version))return manual('ORIGINAL_HISTORY_UNAVAILABLE');
    const submitted=NativeShotSchema.safeParse({...op.value,version:after.data.version});if(!submitted.success||!equal(submitted.data,after.data))return manual('ORIGINAL_HISTORY_UNAVAILABLE');
    const unsupported=changedFields(before.data,after.data).filter(path=>path!=='version'&&!Object.values(paths).some(allowed=>allowed===path));
    if(unsupported.length>128)throw new VersioningError('INPUT_LIMIT','/originalChangeId','Complete unsupported field diagnostics exceed the preview boundary');
    if(unsupported.length)return manual('UNSUPPORTED_FIELD_CHANGE',unsupported);
    const currents=state.head.shots.filter(row=>row.id===op.target);if(currents.length>1)return manual('AMBIGUOUS_TARGET');
    const parsed=currents.length?NativeShotSchema.safeParse(currents[0]):null;if(parsed&&!parsed.success)return manual('ORIGINAL_HISTORY_UNAVAILABLE');const current=parsed?.success?parsed.data:null;
    for(const field of Object.keys(paths) as Field[]){
      const old=value(before.data,field),next=value(after.data,field);if(equal(old,next))continue;
      const now=current?value(current,field):null,reasons:WorkbenchCompensationItem['reasons']=[],lockIds=state.head.locks.filter(lock=>lock.target===op.target&&(lock.fields.length===0||lock.fields.some(path=>overlapsField(path,paths[field])||overlapsField(path,'version')))).map(lock=>lock.id);
      if(!current)reasons.push('OBJECT_REMOVED');
      else{if(!equal(now,next))reasons.push('CURRENT_VALUE_CHANGED');if(current.version<after.data.version)reasons.push('CURRENT_VERSION_PRECEDES_ORIGINAL');if(current.version===Number.MAX_SAFE_INTEGER||state.head.revision.number===Number.MAX_SAFE_INTEGER)reasons.push('VERSION_LIMIT');}
      if(lockIds.length)reasons.push('FIELD_LOCKED');
      plan.items.push({itemId:op.op_id+':'+field,operationId:op.op_id,objectId:op.target,collection:'shots',field,path:paths[field],originalBeforeVersion:before.data.version,originalAfterVersion:after.data.version,currentVersion:current?.version??null,before:old,after:next,current:now,status:reasons.length?'conflicted':'compensable',reasons,lockIds});
    }
  }
  plan.state=plan.items.some(item=>item.status==='compensable')?'ready':plan.items.length?'conflicted':'nothing_to_compensate';return WorkbenchCompensationPlanSchema.parse(plan);
}

/** The host must pass its freshly recomputed plan. A request may select IDs only, never upload inverse values. */
export function selectedCompensationEdits(plan:WorkbenchCompensationPlan,itemIds:readonly string[]){
  if(!itemIds.length||itemIds.length>1024||new Set(itemIds).size!==itemIds.length||plan.state!=='ready')throw new VersioningError('UNDO_SELECTION','/selection','Select distinct compensable field items from the current preview');
  const wanted=new Set(itemIds),selected=plan.items.filter(row=>wanted.has(row.itemId));
  if(selected.length!==wanted.size||selected.some(row=>row.status!=='compensable'||row.currentVersion===null))throw new VersioningError('UNDO_SELECTION','/selection','Selected field is absent, locked or changed');
  const groups=new Map<string,{shot:{id:string;version:number};fields:Record<string,unknown>}>();
  for(const row of selected){const existing=groups.get(row.objectId);if(existing&&existing.shot.version!==row.currentVersion)throw new VersioningError('UNDO_SELECTION','/selection','Selected field versions do not agree');const group=existing??{shot:{id:row.objectId,version:row.currentVersion!},fields:{}};group.fields[row.field]=row.before.present?row.before.value:null;groups.set(row.objectId,group);}
  return {itemIds:selected.map(row=>row.itemId),edits:[...groups.values()].map(row=>WorkbenchCompensationEditSchema.parse(row))};
}
