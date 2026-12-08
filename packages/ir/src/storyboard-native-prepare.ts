import {z} from 'zod';
import {StableId,Segment,Keyframe,RevisionRef} from './legacy/v05-schema.js';
import {StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {NativeShotTakeSchema} from './shot-take.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';

export const STORYBOARD_NATIVE_COMMAND_BYTES=262_144,STORYBOARD_NATIVE_CHANGE_BYTES=524_288;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export const StoryboardEditableObjectSchema=z.discriminatedUnion('collection',[
  z.strictObject({collection:z.literal('segments'),value:Segment}),
  z.strictObject({collection:z.literal('shot_takes'),value:NativeShotTakeSchema}),
  z.strictObject({collection:z.literal('panels'),value:Keyframe})
]);
const changes=<S extends z.ZodType>(value:S)=>z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('create'),value}),
  z.strictObject({kind:z.literal('revise'),expectedVersion:Revision,value}),
  z.strictObject({kind:z.literal('remove'),target:RevisionRef})
]);
export const StoryboardNativeEditSchema=z.discriminatedUnion('collection',[
  z.strictObject({collection:z.literal('segments'),change:changes(Segment)}),
  z.strictObject({collection:z.literal('shot_takes'),change:changes(NativeShotTakeSchema)}),
  z.strictObject({collection:z.literal('panels'),change:changes(Keyframe)})
]);
/** A complete atomic edit can change take selection and coverage together. No dotted field mutation or automatic adoption. */
export const StoryboardNativePrepareCommandSchema=z.strictObject({applicationId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),expectedProjectId:StableId,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,edits:z.array(StoryboardNativeEditSchema).min(1).max(128)})
  .refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=STORYBOARD_NATIVE_COMMAND_BYTES,{message:'Complete storyboard edit exceeds its byte budget'});
export type StoryboardNativePrepareCommand=z.infer<typeof StoryboardNativePrepareCommandSchema>;
export class StoryboardPreparationError extends Error{
  override readonly name='StoryboardPreparationError';
  constructor(readonly code:'INVALID_INPUT'|'CONFLICT'|'NOT_FOUND'|'INPUT_LIMIT'|'INVALID_GRAPH',readonly context:string){super(`${code}: ${context}`);}
}
function fail(code:StoryboardPreparationError['code'],context:string):never{throw new StoryboardPreparationError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
type Row={id:string;version:number}&Record<string,unknown>;
type Edit<T>={kind:'create';value:T}|{kind:'revise';expectedVersion:number;value:T}|{kind:'remove';target:{id:string;version:number}};

/** Pure candidate compiler. The host owns actual baseline/identity allocation, immutable history, locks and explicit human adoption. */
export function prepareNativeStoryboardChange(input:{head:unknown;writeVersion:number;command:unknown;changeId:string;operationIds:string[];authorId:string}){
  const base=StoryboardPackageV09.safeParse(input.head),command=StoryboardNativePrepareCommandSchema.safeParse(input.command),envelope=z.strictObject({changeId:StableId,operationIds:z.array(StableId).min(1).max(128),authorId:StableId}).safeParse({changeId:input.changeId,operationIds:input.operationIds,authorId:input.authorId});
  if(!base.success||!command.success||!envelope.success)fail('INVALID_INPUT','complete storyboard candidate inputs');
  const head=base.data,c=command.data,ids=envelope.data;if(head.revision.status!=='adopted'||head.project.id!==c.expectedProjectId||head.revision.number!==c.expectedSnapshotRevision||input.writeVersion!==c.expectedWriteVersion)fail('CONFLICT','actual adopted storyboard dual versions');
  if(!validateAnchorNativePackage(head).valid)fail('INVALID_GRAPH','actual storyboard baseline');if(head.revision.number>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','storyboard snapshot increment');
  const initial=new Map<string,{collection:string;value:Row}>(),occupied=new Set([head.package_id,head.project.id]);
  for(const [collection,rows] of Object.entries(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&'version'in row){initial.set(row.id,{collection,value:row as Row});occupied.add(row.id);}
  for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);for(const plan of head.blocking_plans??[])for(const camera of plan.layout.cameras)occupied.add(camera.id);
  for(const row of [...head.shot_lineage,...(head.shot_take_lineage??[])])for(const id of [...row.from_ids,...row.to_ids])occupied.add(id);
  const commandIds=[ids.changeId,...ids.operationIds];if(ids.operationIds.length!==c.edits.length||new Set(commandIds).size!==commandIds.length||commandIds.some(id=>occupied.has(id)))fail('CONFLICT','storyboard command identities');for(const id of commandIds)occupied.add(id);
  const preview=structuredClone(head),touched=new Set<string>(),readSet=new Map<string,{id:string;version:number}>(),shotIds=new Set<string>(),segmentIds=new Set<string>(),ops:z.infer<typeof ChangeSetV09>['ops']=[];
  const read=(id:string)=>{const row=initial.get(id);if(row)readSet.set(id,{id,version:row.value.version});return row;};
  const dependencies=(row:Row)=>{
    if(typeof row['shot_id']==='string')shotIds.add(row['shot_id']);if(typeof row['rendition_id']==='string')read(row['rendition_id']);
    const segment=row['segment_revision_id'] as {id:string}|undefined;if(segment)segmentIds.add(segment.id);
    const asset=row['media_asset_id'] as {id:string}|null|undefined;if(asset)read(asset.id);
    const continuity=row['continuity_from'] as {id:string}|null|undefined;if(continuity)read(continuity.id);
    if(typeof row['visible_speaker_id']==='string')read(row['visible_speaker_id']);
    const refs=[...(Array.isArray(row['candidate_asset_ref_ids'])?row['candidate_asset_ref_ids']:[]),row['adopted_asset_ref_id']];for(const id of refs)if(typeof id==='string'){const ref=read(id);if(typeof ref?.value['asset_id']==='string')read(ref.value['asset_id']);}
  };
  function apply<T extends Row>(rows:T[],edit:Edit<T>,collection:'segments'|'shot_takes'|'panels',opId:string):T[]{
    const id=edit.kind==='remove'?edit.target.id:edit.value.id;if(touched.has(id))fail('CONFLICT','one complete storyboard edit per identity');touched.add(id);
    const before=rows.find(row=>row.id===id);if(before){read(id);dependencies(before);if(collection==='segments')segmentIds.add(id);}
    if(edit.kind==='create'){
      if(occupied.has(id)||before||edit.value.version!==1)fail('CONFLICT','fresh storyboard object identity and initial version');occupied.add(id);dependencies(edit.value);if(collection==='segments')segmentIds.add(id);ops.push({op:'add',op_id:opId,collection,value:edit.value});return [...rows,structuredClone(edit.value)];
    }
    if(!before)fail('NOT_FOUND','original storyboard object '+id);const expected=edit.kind==='remove'?edit.target.version:edit.expectedVersion;if(before.version!==expected)fail('CONFLICT','original storyboard object version '+id);
    if(edit.kind==='remove'){ops.push({op:'remove',op_id:opId,collection,target:id});return rows.filter(row=>row.id!==id);}
    if(edit.value.version!==expected||expected>=Number.MAX_SAFE_INTEGER)fail('CONFLICT','replacement storyboard version '+id);
    if(JSON.stringify(before)===JSON.stringify(edit.value))fail('CONFLICT','unchanged storyboard object '+id);dependencies(edit.value);if(collection==='segments')segmentIds.add(id);
    ops.push({op:'replace',op_id:opId,collection,target:id,value:edit.value});return rows.map(row=>row.id===id?{...structuredClone(edit.value),version:expected+1}:row);
  }
  for(const [index,edit] of c.edits.entries())switch(edit.collection){
    case 'segments':preview.segments=apply(preview.segments,edit.change,'segments',ids.operationIds[index]!);break;
    case 'shot_takes':preview.shot_takes=apply(preview.shot_takes,edit.change,'shot_takes',ids.operationIds[index]!);break;
    case 'panels':preview.panels=apply(preview.panels,edit.change,'panels',ids.operationIds[index]!);break;
  }
  // Shared segments may serve nonadjacent scenes. Keep every existing use in the preparation read set.
  for(const take of head.shot_takes)if(segmentIds.has(take.segment_revision_id.id)){read(take.id);dependencies(take);}
  for(const id of segmentIds){const row=read(id);if(row)dependencies(row.value);}
  for(const id of shotIds){const row=read(id),shot=head.shots.find(value=>value.id===id);if(!row||!shot)continue;read(shot.rendition_id);read(shot.scene_id);const scene=head.scenes.find(value=>value.id===shot.scene_id);if(scene)read(scene.episode_id);
    for(const beat of shot.beat_refs){read(beat);for(const line of head.lines)if(line.beat_id===beat){read(line.id);read(line.speaker_id);}}
    for(const take of head.shot_takes)if(take.shot_id===id){read(take.id);read(take.segment_revision_id.id);dependencies(take);}for(const panel of head.panels)if(panel.shot_id===id){read(panel.id);dependencies(panel);}
  }
  preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};const report=validateAnchorNativePackage(preview);if(!report.valid)fail('INVALID_GRAPH','complete proposed storyboard: '+report.errors[0]!.code+' '+report.errors[0]!.where);
  const request=ChangeSetV09.parse({schema_version:head.schema_version,id:ids.changeId,base_revision:head.revision.number,author:{kind:'user',id:ids.authorId},status:'candidate',base_revisions:[...readSet.values()].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),ops});
  if(new TextEncoder().encode(JSON.stringify(request)).byteLength>STORYBOARD_NATIVE_CHANGE_BYTES)fail('INPUT_LIMIT','complete storyboard candidate and read set');const result={request,preview,meaning:'storyboard_native_candidate_only' as const};freeze(result);return result;
}
