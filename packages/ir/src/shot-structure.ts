import {z} from 'zod';
import {Duration,RevisionRef,StableId} from './legacy/v05-schema.js';
import {NativeShotSchema,ChangeSetV09} from './anchor-native-schema.js';
import {StoryboardWorkbenchQuerySchema,storyboardWorkbenchMatches,type StoryboardWorkbench} from './storyboard-workbench.js';
import {compareKeys,durationValue,equal,seconds,sum} from '@camery/timeline';
import {jsonEqual} from './storyboard-native-match.js';

export const SHOT_STRUCTURE_COMMAND_BYTES=262144,SHOT_STRUCTURE_SHOT_BYTES=262144;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const ShotStructurePartSchema=z.strictObject({id:StableId,displayNo:Text(256).nullable(),visualPurpose:Text(4000),action:Text(16384),duration:Duration});
export const ShotStructureOperationSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('split'),target:RevisionRef,parts:z.array(ShotStructurePartSchema.extend({boundaryAfter:z.enum(['source_start','source_end']).nullable()})).min(2).max(16)})
    .refine(value=>value.parts.every((part,index)=>index===value.parts.length-1?part.boundaryAfter===null:part.boundaryAfter!==null)),
  z.strictObject({kind:z.literal('merge'),targets:z.array(RevisionRef).min(2).max(16),template:RevisionRef,into:ShotStructurePartSchema})
]);
export const ShotStructureCommandSchema=StoryboardWorkbenchQuerySchema.extend({applicationId:Key,projectionDigest:Hash,operation:ShotStructureOperationSchema})
  .refine(value=>{const op=value.operation,targets=op.kind==='split'?[op.target]:op.targets,newIds=op.kind==='split'?op.parts.map(row=>row.id):[op.into.id];return new Set(targets.map(row=>row.id)).size===targets.length&&new Set(newIds).size===newIds.length&&newIds.every(id=>!targets.some(row=>row.id===id))&&new TextEncoder().encode(JSON.stringify(value)).byteLength<=SHOT_STRUCTURE_COMMAND_BYTES;});
export type ShotStructureCommand=z.infer<typeof ShotStructureCommandSchema>;
/** These host-allocated take IDs are saved with the original intent before native submission. */
export const ShotStructureEvidenceSchema=z.strictObject({version:z.literal(1),command:ShotStructureCommandSchema,packageDigest:Hash,generatedIds:z.array(StableId).max(8192)})
  .refine(value=>new Set(value.generatedIds).size===value.generatedIds.length);
export type ShotStructureEvidence=z.infer<typeof ShotStructureEvidenceSchema>;
export class ShotStructureError extends Error{override readonly name='ShotStructureError';constructor(readonly code:'INVALID_INPUT'|'CONFLICT'|'NOT_FOUND'|'INPUT_LIMIT',readonly context:string){super(`${code}: ${context}`);}}
export const shotStructureQuery=(command:ShotStructureCommand)=>StoryboardWorkbenchQuerySchema.parse({expectedProjectId:command.expectedProjectId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,episode:command.episode,rendition:command.rendition,timing:command.timing});
export const shotStructureTargets=(command:ShotStructureCommand)=>command.operation.kind==='split'?[command.operation.target]:command.operation.targets;
const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;

/** Creative replacements inherit a declared source. No interpolation, generated media or fabricated probe timing. */
export function buildShotStructure(projection:StoryboardWorkbench,command:ShotStructureCommand){
  if(projection.digest!==command.projectionDigest||!storyboardWorkbenchMatches(shotStructureQuery(command),projection))throw new ShotStructureError('CONFLICT','original complete storyboard source');
  const targetPins=shotStructureTargets(command),shots=targetPins.map(pin=>{const shot=projection.rhythm.source.shots.find(row=>same(row,pin));if(!shot)throw new ShotStructureError('NOT_FOUND','exact source shot');return shot;}),first=shots[0]!,last=shots.at(-1)!;
  if(shots.some(shot=>shot.scene_id!==first.scene_id||shot.rendition_id!==first.rendition_id))throw new ShotStructureError('CONFLICT','structure edit remains in one scene and rendition');
  const sceneShots=projection.rhythm.source.shots.filter(row=>row.scene_id===first.scene_id).toSorted((a,b)=>compareKeys(a.order_key,b.order_key)),start=sceneShots.findIndex(row=>row.id===first.id);
  if(shots.some((shot,index)=>sceneShots[start+index]?.id!==shot.id))throw new ShotStructureError('CONFLICT','merge targets must be adjacent in original chronological order');
  const op=command.operation,template=op.kind==='split'?first:shots.find(row=>same(row,op.template));if(!template)throw new ShotStructureError('INVALID_INPUT','explicit merge inheritance source');
  const parts=op.kind==='split'?op.parts:[op.into],allMeasured=shots.every(row=>row.duration.measured!==null);
  if(!equal(sum(shots.map(row=>seconds(row.duration.planned))),sum(parts.map(row=>seconds(row.duration.planned))))||parts.some(row=>(row.duration.measured!==null)!==allMeasured)||!equal(sum(shots.map(row=>durationValue(row.duration))),sum(parts.map(row=>durationValue(row.duration)))))throw new ShotStructureError('INVALID_INPUT','preserve both planned and declared effective duration; measured corrections cannot disappear');
  const union=(values:readonly string[][])=>[...new Set(values.flat())];
  const into=parts.map((part,index)=>{const value=structuredClone(template);value.id=part.id;value.version=1;value.order_key=first.order_key;value.visual_purpose=part.visualPurpose;value.action=part.action;value.duration={...part.duration};if(part.displayNo===null)delete value.display_no;else value.display_no=part.displayNo;
    if(op.kind==='split'){const previous=index===0?null:op.parts[index-1]!,current=op.parts[index]!;value.start_state=structuredClone(previous===null?first.start_state:previous.boundaryAfter==='source_start'?first.start_state:first.end_state);value.end_state=structuredClone(current.boundaryAfter===null?first.end_state:current.boundaryAfter==='source_start'?first.start_state:first.end_state);}
    else{value.start_state=structuredClone(first.start_state);value.end_state=structuredClone(last.end_state);value.beat_refs=union(shots.map(row=>row.beat_refs));value.asset_ref_ids=union(shots.map(row=>row.asset_ref_ids));}
    const parsed=NativeShotSchema.parse(value);if(new TextEncoder().encode(JSON.stringify(parsed)).byteLength>SHOT_STRUCTURE_SHOT_BYTES)throw new ShotStructureError('INPUT_LIMIT','complete replacement shot');const {version:_,...body}=parsed;return body;});
  return {sources:shots,replacements:into,operation:op.kind==='split'?{op:'split' as const,target:first.id,into}: {op:'merge' as const,targets:shots.map(row=>row.id),into:into[0]!}};
}

export function prepareShotStructureRequest(input:{projection:StoryboardWorkbench;command:ShotStructureCommand;changeId:string;operationId:string;authorId:string}){
  const ids=z.strictObject({changeId:StableId,operationId:StableId,authorId:StableId}).parse({changeId:input.changeId,operationId:input.operationId,authorId:input.authorId}),command=ShotStructureCommandSchema.parse(input.command),prepared=buildShotStructure(input.projection,command),occupied=new Set(input.projection.readSet.map(row=>row.id));
  const newIds=[ids.changeId,ids.operationId,...prepared.replacements.map(row=>row.id)];if(new Set(newIds).size!==newIds.length||newIds.some(id=>occupied.has(id)||id===input.projection.rhythm.source.packageId||id===command.expectedProjectId))throw new ShotStructureError('CONFLICT','fresh structure command and replacement identities');
  const request=ChangeSetV09.parse({schema_version:'0.9.0-draft',id:ids.changeId,base_revision:command.expectedSnapshotRevision,author:{kind:'user',id:ids.authorId},status:'candidate',base_revisions:prepared.sources.map(row=>({id:row.id,version:row.version})),ops:[{...prepared.operation,op_id:ids.operationId}]});
  return {request,...prepared};
}

export function shotStructureEvidenceMatchesRequest(evidence:ShotStructureEvidence,request:z.infer<typeof ChangeSetV09>){
  const c=evidence.command,op=request.ops[0],declared=c.operation;if(request.ops.length!==1||request.base_revision!==c.expectedSnapshotRevision||!op||op.op!==declared.kind||op.op!=='split'&&op.op!=='merge')return false;
  const targets=op.op==='split'?[op.target]:op.targets,newIds=op.op==='split'?op.into.map(row=>row.id):[op.into.id],parts=declared.kind==='split'?declared.parts:[declared.into];
  const bodies=op.op==='split'?op.into:[op.into];
  return jsonEqual(targets,shotStructureTargets(c).map(row=>row.id))&&jsonEqual(newIds,parts.map(row=>row.id))&&bodies.every((body,index)=>{const part=parts[index]!;return body.rendition_id===c.rendition.id&&body.visual_purpose===part.visualPurpose&&body.action===part.action&&jsonEqual(body.duration,part.duration)&&(part.displayNo===null?body.display_no===undefined:body.display_no===part.displayNo);})&&evidence.generatedIds.every(id=>![request.id,op.op_id,...targets,...newIds].includes(id))&&shotStructureTargets(c).every(pin=>request.base_revisions.some(row=>same(row,pin)));
}
