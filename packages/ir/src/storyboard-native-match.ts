import type {StoryboardNativePrepareCommand} from './storyboard-native-prepare.js';
import type {WorkbenchCandidateDetail} from './workbench.js';

export type StoryboardNativeEdit=StoryboardNativePrepareCommand['edits'][number];
export const storyboardEditId=(edit:StoryboardNativeEdit)=>edit.change.kind==='remove'?edit.change.target.id:edit.change.value.id;
/** Complete after bodies are fixed by the original command, not whichever object is selected when the ACK arrives. */
export function storyboardCandidateMatches(command:StoryboardNativePrepareCommand,value:WorkbenchCandidateDetail):boolean{
  const operations=value.operations;if(!value.managed||value.source.kind!=='manual'||value.applicationId!==command.applicationId||value.baseRevision!==command.expectedSnapshotRevision||value.baseWriteVersion!==command.expectedWriteVersion||value.scope.kind!=='project'||value.scope.id!==command.expectedProjectId||!operations||operations.length!==command.edits.length)return false;
  if(new Set(command.edits.map(storyboardEditId)).size!==command.edits.length)return false;
  for(const [index,edit] of command.edits.entries()){
    const op=operations[index],kind=edit.change.kind==='create'?'add':edit.change.kind==='revise'?'replace':'remove';if(!op||op.kind!==kind||op.collection!==edit.collection||op.target!==storyboardEditId(edit))return false;
  }
  if(!value.differences.length)return value.status!=='candidate'&&value.status!=='adopted';
  if(value.differences.length!==command.edits.length||new Set(value.differences.map(row=>row.collection+':'+row.id)).size!==value.differences.length)return false;
  for(const edit of command.edits){
    const d=value.differences.find(row=>row.collection===edit.collection&&row.id===storyboardEditId(edit));if(!d)return false;
    if(edit.change.kind==='remove'){if(d.kind!=='remove'||d.after!==null||d.before?.['id']!==edit.change.target.id||d.before['version']!==edit.change.target.version)return false;}
    else{
      const expected={...edit.change.value,version:edit.change.kind==='create'?1:edit.change.expectedVersion+1};
      if(d.kind!==(edit.change.kind==='create'?'add':'replace')||!jsonEqual(d.after,expected))return false;
      if(edit.change.kind==='create'?d.before!==null:d.before?.['id']!==edit.change.value.id||d.before['version']!==edit.change.expectedVersion)return false;
    }
  }
  return true;
}
/** Compare JSON object content without depending on field insertion order; arrays retain business order. */
export function jsonEqual(left:unknown,right:unknown):boolean{
  if(left===right)return true;if(left===null||right===null||typeof left!=='object'||typeof right!=='object')return false;
  if(Array.isArray(left)||Array.isArray(right))return Array.isArray(left)&&Array.isArray(right)&&left.length===right.length&&left.every((row,index)=>jsonEqual(row,right[index]));
  const a=left as Record<string,unknown>,b=right as Record<string,unknown>,keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&jsonEqual(a[key],b[key]));
}
