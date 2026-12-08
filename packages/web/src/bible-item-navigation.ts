import type {BibleCandidateView} from '@camery/bible/http';
import type {BibleDraft} from './bible-review-state.js';

export type BibleItemTarget={kind:'entity'|'relation'|'claim';id:string};
export type BibleItemLocation=
  |{kind:'entity';area:'groups';index:number;groupId:string;memberIndex:number}
  |{kind:'entity';area:'rejected';index:number}
  |{kind:'relation'|'claim';index:number};
export interface BiblePageFocus{sequence:number;index:number}
export interface BibleItemFocus{
  candidate:BibleCandidateView;draft:BibleDraft;target:BibleItemTarget;location:BibleItemLocation;
  sequence:number;page:BiblePageFocus;memberPage:BiblePageFocus|null;
}

function uniqueIndex<T>(items:readonly T[],matches:(value:T)=>boolean):number|null{
  let found:number|null=null;
  for(let index=0;index<items.length;index++)if(matches(items[index]!)){if(found!==null)return null;found=index;}
  return found;
}

/** Locate original IDs in the actual current partition, never by a shared name or a suggested merge. */
export function bibleItemLocation(candidate:BibleCandidateView,draft:BibleDraft,target:BibleItemTarget):BibleItemLocation|null{
  if(target.kind==='relation'){
    const index=uniqueIndex(candidate.relations,item=>item.id===target.id);return index===null?null:{kind:'relation',index};
  }
  if(target.kind==='claim'){
    const index=uniqueIndex(candidate.claims,item=>item.id===target.id);return index===null?null:{kind:'claim',index};
  }
  if(uniqueIndex(candidate.entities,item=>item.id===target.id)===null)return null;
  const memberships=draft.groups.flatMap((group,index)=>group.memberIds.flatMap((id,memberIndex)=>id===target.id?[{index,groupId:group.id,memberIndex}]:[]));
  const rejected=draft.rejectedEntityIds.filter(id=>id===target.id).length;
  if(memberships.length===1&&rejected===0){
    const member=memberships[0]!;
    if(uniqueIndex(draft.groups,group=>group.id===member.groupId)===null)return null;
    return {kind:'entity',area:'groups',...member};
  }
  if(memberships.length===0&&rejected===1){
    // The existing rejected reader follows the candidate array, not rejection action order.
    const index=candidate.entities.filter(entity=>draft.rejectedEntityIds.includes(entity.id)).findIndex(entity=>entity.id===target.id);
    return index<0?null:{kind:'entity',area:'rejected',index};
  }
  return null;
}

export interface BibleIndexRow{target:BibleItemTarget;index:number;kind:string;title:string;body:string;values:readonly string[];entityIds:readonly string[]}
function rawValues(input:unknown):string[]{
  if(typeof input==='string')return [input];
  if(typeof input==='number')return [String(input)];
  if(Array.isArray(input))return input.flatMap(rawValues);
  if(input!==null&&typeof input==='object')return Object.values(input).flatMap(rawValues);
  return [];
}
/** Candidate transport has already captured these bounded original arrays; strings remain literal. */
export function bibleIndexRows(candidate:BibleCandidateView):BibleIndexRow[]{
  return [
    ...candidate.entities.map((entity,index):BibleIndexRow=>({target:{kind:'entity',id:entity.id},index,kind:entity.kind,title:entity.name,body:entity.description,values:rawValues(entity),entityIds:[]})),
    ...candidate.relations.map((relation,index):BibleIndexRow=>({target:{kind:'relation',id:relation.id},index,kind:'relation',title:relation.label,body:`${relation.from} → ${relation.to}`,values:rawValues(relation),entityIds:[relation.from,relation.to]})),
    ...candidate.claims.map((claim,index):BibleIndexRow=>({target:{kind:'claim',id:claim.id},index,kind:claim.kind,title:claim.text,body:'',values:rawValues(claim),entityIds:claim.entityIds})),
  ];
}
