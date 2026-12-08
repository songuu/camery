import {ChangeSet} from '@camery/ir';
import {applyShotEdit,ShotEditError} from './shot-edits.js';
import {objects,jsonSignature} from './objects.js';
import {VersioningError} from './errors.js';
import {TimelineError} from '@camery/timeline';
import type {VersionState} from './types.js';

/** Discover implicit writes from the real complete native graph before the one immutable request is persisted. */
export function prepareShotStructureReadSet(state:VersionState,input:unknown,newId:()=>string){
  const request=ChangeSet.parse(input),operation=request.ops[0];if(state.head.schema_version!=='0.9.0-draft'||request.schema_version!=='0.9.0-draft'||request.ops.length!==1||!operation||operation.op!=='split'&&operation.op!=='merge')throw new VersioningError('SHOT_STRUCTURE','/ops','Expected one native split or merge');
  const generatedIds:string[]=[];
  try{const preview=applyShotEdit(state.head,operation,{newId:()=>{const id=newId();generatedIds.push(id);return id;}}),before=objects(state.head),after=objects(preview),readSet=new Map(request.base_revisions.map(row=>[row.id,{...row}]));
    for(const [id,row] of before)if(!after.has(id)||jsonSignature(after.get(id)!.value)!==jsonSignature(row.value)){const previous=readSet.get(id);if(previous&&previous.version!==row.value.version)throw new VersioningError('REVISION_CONFLICT','/base_revisions/'+id,'Implicit write differs from its supplied source pin');readSet.set(id,{id,version:row.value.version});}
    return {request:ChangeSet.parse({...request,base_revisions:[...readSet.values()].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)}),generatedIds};
  }catch(problem){if(problem instanceof ShotEditError||problem instanceof TimelineError)throw new VersioningError(problem.code,problem.where,problem.message);throw problem;}
}
