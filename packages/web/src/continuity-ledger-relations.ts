import type {ContinuityLedger} from '@camery/ir';

export type ContinuityLedgerBook='facts'|'knowledge'|'characters'|'threads';
export type ContinuityLedgerRelation=
  |{kind:'fact';factId:string}
  |{kind:'knowers';factId:string}
  |{kind:'character_knowledge';characterId:string}
  |{kind:'knowledge_pair';characterId:string;factId:string}
  |{kind:'character_state';characterId:string};
export function continuityRelationBook(value:ContinuityLedgerRelation):ContinuityLedgerBook{return value.kind==='fact'?'facts':value.kind==='character_state'?'characters':'knowledge';}
export function continuityRelationLabel(value:ContinuityLedgerRelation):string{
  switch(value.kind){
    case 'fact':return `原事实 ${value.factId}`;
    case 'knowers':return `原事实 ${value.factId} 的全部知情记录`;
    case 'character_knowledge':return `原角色 ${value.characterId} 的全部知情记录`;
    case 'knowledge_pair':return `原角色 ${value.characterId} 对原事实 ${value.factId} 的知情记录`;
    case 'character_state':return `原角色 ${value.characterId} 的原账状态`;
  }
}
/** Exact IDs select records from this captured ledger; association alone cannot establish temporal knowledge. */
export function matchesContinuityRelation(ledger:ContinuityLedger,book:ContinuityLedgerBook,index:number,value:ContinuityLedgerRelation|null):boolean{
  if(value===null)return true;if(book!==continuityRelationBook(value))return false;
  switch(value.kind){
    case 'fact':return ledger.facts[index]?.id===value.factId;
    case 'knowers':return ledger.knowledge[index]?.factId===value.factId;
    case 'character_knowledge':return ledger.knowledge[index]?.characterId===value.characterId;
    case 'knowledge_pair':return ledger.knowledge[index]?.characterId===value.characterId&&ledger.knowledge[index]?.factId===value.factId;
    case 'character_state':return ledger.characters[index]?.value.characterId===value.characterId;
  }
}
