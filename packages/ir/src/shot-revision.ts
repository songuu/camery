import {z} from 'zod';
import {RevisionRef,StableId} from './legacy/v05-schema.js';
import {NativeShotSchema,StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {StoryboardWorkbenchQuerySchema,storyboardWorkbenchMatches,type StoryboardWorkbench} from './storyboard-workbench.js';
import {jsonEqual} from './storyboard-native-match.js';
import {add,compareKeys,keyBetween,rational,seconds,toSeconds,TimelineError,type Rational} from '@camery/timeline';
import {applyNativeShotFieldValues} from './native-shot-fields.js';
import type {RhythmSpan} from './rhythm-strip.js';

export const SHOT_REVISION_COMMAND_BYTES=262144,SHOT_REVISION_CHANGE_BYTES=524288,SHOT_REVISION_SHOT_BYTES=262144;
const Text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const ShotRevisionFieldsSchema=z.strictObject({displayNo:Text(256).nullable().optional(),visualPurpose:Text(4000).optional(),action:Text(16384).optional(),plannedSeconds:z.number().positive().optional(),continuityBreak:Text(4000).nullable().optional(),productionTier:NativeShotSchema.shape.production_tier.unwrap().nullable().optional(),orderKey:z.string().max(1024).regex(/^[0-9A-Za-z]+$/).optional()}).refine(value=>Object.keys(value).length>0);
export type ShotRevisionFields=z.infer<typeof ShotRevisionFieldsSchema>;
export const ShotRevisionEditSchema=z.strictObject({shot:RevisionRef,fields:ShotRevisionFieldsSchema});
export type ShotRevisionEdit=z.infer<typeof ShotRevisionEditSchema>;
export const ShotRevisionCommandSchema=StoryboardWorkbenchQuerySchema.extend({applicationId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),projectionDigest:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),edits:z.array(ShotRevisionEditSchema).min(1).max(128)})
  .refine(value=>new Set(value.edits.map(row=>row.shot.id)).size===value.edits.length&&new TextEncoder().encode(JSON.stringify(value)).byteLength<=SHOT_REVISION_COMMAND_BYTES);
export type ShotRevisionCommand=z.infer<typeof ShotRevisionCommandSchema>;
export class ShotRevisionError extends Error{override readonly name='ShotRevisionError';constructor(readonly code:'INVALID_INPUT'|'INVALID_GRAPH'|'CONFLICT'|'NOT_FOUND'|'INPUT_LIMIT'|'ORDER_SPACE',readonly context:string){super(`${code}: ${context}`);}}
export const shotRevisionQuery=(command:ShotRevisionCommand)=>StoryboardWorkbenchQuerySchema.parse({expectedProjectId:command.expectedProjectId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,episode:command.episode,rendition:command.rendition,timing:command.timing});
const pin=(row:{id:string;version:number})=>({id:row.id,version:row.version}),wire=(value:Rational)=>({numerator:value.numerator.toString(),denominator:value.denominator.toString()});

/** Closed business fields only: references, IDs, measured declarations, layout and other hand edits remain intact. */
export function applyShotRevisionFields(original:z.infer<typeof NativeShotSchema>,input:ShotRevisionFields){
  return applyNativeShotFieldValues(original,ShotRevisionFieldsSchema.parse(input));
}

/** Draft presentation data has no official digest or fabricated revision increment. */
function preview(projection:StoryboardWorkbench,edits:readonly ShotRevisionEdit[]){
  const source=projection.rhythm.source,editMap=new Map(edits.map(row=>[row.shot.id,row]));if(editMap.size!==edits.length||edits.length>128)throw new ShotRevisionError('INVALID_INPUT','one complete field patch per original shot');
  const scenes=new Map(source.scenes.map(row=>[row.id,row])),found=new Set<string>();
  const shots=source.shots.map(original=>{const edit=editMap.get(original.id);if(!edit)return original;if(edit.shot.version!==original.version)throw new ShotRevisionError('CONFLICT','exact original shot');found.add(original.id);return applyShotRevisionFields(original,edit.fields);}).toSorted((a,b)=>compareKeys(scenes.get(a.scene_id)!.order_key,scenes.get(b.scene_id)!.order_key)||compareKeys(a.order_key,b.order_key));
  if(found.size!==edits.length)throw new ShotRevisionError('NOT_FOUND','edited shot outside original projection');const ordering=new Set<string>();for(const shot of shots){const key=shot.scene_id+'/'+shot.order_key;if(ordering.has(key))throw new ShotRevisionError('CONFLICT','duplicate draft shot order');ordering.add(key);}
  let total=rational(0n);const spans:RhythmSpan[]=shots.map((shot,order)=>{const measured=projection.rhythm.query.timing==='measured_if_available'&&shot.duration.measured!==null,duration=seconds(measured?shot.duration.measured!:shot.duration.planned),start=total;total=add(total,duration);return {shot:pin(shot),scene:pin(scenes.get(shot.scene_id)!),order,start:wire(start),end:wire(total),duration:wire(duration),startSecond:toSeconds(start),endSecond:toSeconds(total),durationSecond:toSeconds(duration),basis:measured?'measured':'planned',plannedSecond:shot.duration.planned,declaredMeasuredSecond:shot.duration.measured};});
  return {shots,spans,total:wire(total),totalSecond:toSeconds(total)};
}
export function previewShotRevisions(projection:StoryboardWorkbench,edits:readonly ShotRevisionEdit[]){try{return preview(projection,edits);}catch(problem){if(problem instanceof TimelineError)throw new ShotRevisionError(['TIME_OVERFLOW','TIME_UNDERFLOW'].includes(problem.code)?'INPUT_LIMIT':'INVALID_INPUT','draft exact time / ordering '+problem.code);throw problem;}}

export function moveShotRevision(projection:StoryboardWorkbench,edits:readonly ShotRevisionEdit[],shotId:string,direction:'earlier'|'later'):ShotRevisionEdit[]{
  const draft=previewShotRevisions(projection,edits),shot=draft.shots.find(row=>row.id===shotId);if(!shot)throw new ShotRevisionError('NOT_FOUND','move original shot');const group=draft.shots.filter(row=>row.scene_id===shot.scene_id),index=group.findIndex(row=>row.id===shotId),destination=index+(direction==='earlier'?-1:1);if(destination<0||destination>=group.length)throw new ShotRevisionError('CONFLICT','move remains in this scene');
  const remaining=group.filter(row=>row.id!==shotId),before=remaining[destination-1]?.order_key??null,after=remaining[destination]?.order_key??null,orderKey=keyBetween(before,after);if(orderKey===null||orderKey.length>1024)throw new ShotRevisionError('ORDER_SPACE','explicit reorder requires an available key gap');
  const original=projection.rhythm.source.shots.find(row=>row.id===shotId)!,old=edits.find(row=>row.shot.id===shotId),fields:ShotRevisionFields={...old?.fields,orderKey};if(orderKey===original.order_key)delete fields.orderKey;
  const others=edits.filter(row=>row.shot.id!==shotId),result=Object.keys(fields).length?[...others,{shot:pin(original),fields}]:others;previewShotRevisions(projection,result);return result;
}

export function prepareShotRevisionChange(input:{head:unknown;writeVersion:number;projection:StoryboardWorkbench;command:unknown;changeId:string;operationIds:string[];authorId:string;authorKind?:'user'|'agent_run'}){
  const head=StoryboardPackageV09.parse(input.head),command=ShotRevisionCommandSchema.parse(input.command),ids=z.strictObject({changeId:StableId,operationIds:z.array(StableId).min(1).max(128),authorId:StableId,authorKind:z.enum(['user','agent_run']).default('user')}).parse({changeId:input.changeId,operationIds:input.operationIds,authorId:input.authorId,authorKind:input.authorKind}),source=input.projection;
  if(head.revision.status!=='adopted'||head.project.id!==command.expectedProjectId||head.package_id!==source.rhythm.source.packageId||head.revision.number!==command.expectedSnapshotRevision||input.writeVersion!==command.expectedWriteVersion||source.digest!==command.projectionDigest||!storyboardWorkbenchMatches(shotRevisionQuery(command),source))throw new ShotRevisionError('CONFLICT','actual adopted full projection and dual versions');
  if(!validateAnchorNativePackage(head).valid)throw new ShotRevisionError('INVALID_GRAPH','actual native shot source');if(head.revision.number>=Number.MAX_SAFE_INTEGER)throw new ShotRevisionError('INPUT_LIMIT','shot revision snapshot increment');
  const occupied=new Set([head.package_id,head.project.id]);for(const values of Object.values(head))if(Array.isArray(values))for(const row of values)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);for(const plan of head.blocking_plans??[])for(const camera of plan.layout.cameras)occupied.add(camera.id);
  const commandIds=[ids.changeId,...ids.operationIds];if(ids.operationIds.length!==command.edits.length||new Set(commandIds).size!==commandIds.length||commandIds.some(id=>occupied.has(id)))throw new ShotRevisionError('CONFLICT','shot revision command identities');
  const preview=structuredClone(head),readSet:ReturnType<typeof pin>[]=[],ops:z.infer<typeof ChangeSetV09>['ops']=[];
  for(const [index,edit] of command.edits.entries()){const original=head.shots.find(row=>row.id===edit.shot.id),offered=source.rhythm.source.shots.find(row=>row.id===edit.shot.id);if(!original||!offered)throw new ShotRevisionError('NOT_FOUND','actual original shot');if(original.version!==edit.shot.version||!jsonEqual(original,offered))throw new ShotRevisionError('CONFLICT','complete original shot body');if(original.version>=Number.MAX_SAFE_INTEGER)throw new ShotRevisionError('INPUT_LIMIT','shot object version increment');const after=applyShotRevisionFields(original,edit.fields);if(jsonEqual(after,original))throw new ShotRevisionError('CONFLICT','unchanged shot fields');if(new TextEncoder().encode(JSON.stringify(after)).byteLength>SHOT_REVISION_SHOT_BYTES)throw new ShotRevisionError('INPUT_LIMIT','complete revised shot');
    readSet.push(pin(original));preview.shots=preview.shots.map(row=>row.id===original.id?{...after,version:original.version+1}:row);ops.push({op:'replace',op_id:ids.operationIds[index]!,collection:'shots',target:original.id,value:after});}
  // No reference field is writable. Full snapshot/write CAS fences all surrounding sources; object read pins are the mutations.
  preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};const checked=validateAnchorNativePackage(preview);if(!checked.valid)throw new ShotRevisionError('INVALID_GRAPH','complete revised storyboard '+checked.errors[0]!.code+' '+checked.errors[0]!.where);
  const request=ChangeSetV09.parse({schema_version:head.schema_version,id:ids.changeId,base_revision:head.revision.number,author:{kind:ids.authorKind,id:ids.authorId},status:'candidate',base_revisions:readSet,ops});if(new TextEncoder().encode(JSON.stringify(request)).byteLength>SHOT_REVISION_CHANGE_BYTES)throw new ShotRevisionError('INPUT_LIMIT','complete native shot revision request');return {request,preview,meaning:'shot_revision_candidate_only' as const};
}
