import {jsonSignature} from './objects';
import type {ObjectRevision,VersionState} from './types';

/** Stream actual immutable membership events up to each requested snapshot. This never builds a formal native package. */
export function visitOwnedSourceHistory(state:VersionState,collections:readonly string[],revisions:readonly number[],visit:(revision:number,rows:Record<string,unknown[]>)=>void,fail:(where:string,message:string)=>never):void{
  const selected=new Set(collections),exact=new Map<string,string>(),events:ObjectRevision[]=[],snapshots=new Set<number>([state.head.revision.number]);
  const remember=(collection:string,id:string,version:number,value:Record<string,unknown>,where:string)=>{if(value['id']!==id||value['version']!==version)fail(where,'Historical source identity differs from its immutable record');const key=JSON.stringify([collection,id,version]),signature=jsonSignature(value),before=exact.get(key);if(before!==undefined&&before!==signature)fail(where,'One exact source version contains contradictory values');exact.set(key,signature);};
  for(const row of state.revisions){if(row.change_set_id===null)snapshots.add(row.snapshot_revision);if(!selected.has(row.collection))continue;if(row.value)remember(row.collection,row.object_id,row.version,row.value,'/history/'+row.object_id);events.push(row);}
  const current=Object.fromEntries(collections.map(collection=>{const values=(state.head as unknown as Record<string,unknown>)[collection]??[];if(!Array.isArray(values))fail('/head/'+collection,'Owned source collection is not an array');for(const row of values){if(!row||typeof row!=='object'||typeof row['id']!=='string'||typeof row['version']!=='number')fail('/head/'+collection,'Owned source row has no versioned identity');remember(collection,row['id'],row['version'],row,'/head/'+collection+'/'+row['id']);}return [collection,values];}));
  for(const adoption of state.adoptions){snapshots.add(adoption.from_revision);snapshots.add(adoption.to_revision);}
  const upgrades=new Set(state.changes.filter(row=>row.status==='adopted'&&row.request.ops.some(op=>op.op==='upgrade_schema'&&op.to==='0.9.0-draft')).map(row=>row.request.id)),firstNative=state.adoptions.filter(row=>upgrades.has(row.change_set_id)).map(row=>row.to_revision).toSorted((a,b)=>a-b)[0];
  events.sort((a,b)=>a.snapshot_revision-b.snapshot_revision||(a.object_id<b.object_id?-1:a.object_id>b.object_id?1:0));const latest=new Map<string,ObjectRevision>();let position=0;
  for(const revision of [...new Set(revisions)].toSorted((a,b)=>a-b)){
    if(revision>state.head.revision.number||!snapshots.has(revision)||firstNative!==undefined&&revision<firstNative)fail('/history/'+revision,'Exact owned native source snapshot is unavailable');
    while(position<events.length&&events[position]!.snapshot_revision<=revision){const row=events[position++]!,before=latest.get(row.object_id);if(before&&before.collection!==row.collection)fail('/history/'+row.object_id,'Source identity changes collection');if(before?.snapshot_revision===row.snapshot_revision&&jsonSignature(before.value)!==jsonSignature(row.value))fail('/history/'+row.object_id,'One source snapshot contains contradictory membership');latest.set(row.object_id,row);}
    visit(revision,revision===state.head.revision.number?current:Object.fromEntries(collections.map(collection=>[collection,[...latest.values()].filter(row=>row.collection===collection&&row.value!==null).map(row=>row.value)])));
  }
}
