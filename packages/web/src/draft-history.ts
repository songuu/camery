import {useCallback,useReducer,type Dispatch,type SetStateAction} from 'react';

const LIMIT=20;
export interface DraftHistory<T>{draft:T;past:readonly T[];future:readonly T[]}
export type DraftHistoryAction<T>={kind:'edit';change:SetStateAction<T>}|{kind:'undo'|'redo';expected:T};

/** Immutable draft snapshots travel together; editing after undo discards only the old redo branch. */
export function reduceDraftHistory<T>(state:DraftHistory<T>,action:DraftHistoryAction<T>):DraftHistory<T>{
  if(action.kind==='edit'){
    const next=typeof action.change==='function'?(action.change as (previous:T)=>T)(state.draft):action.change;
    if(next===state.draft)return state;
    return {draft:next,past:[...state.past.slice(-(LIMIT-1)),state.draft],future:[]};
  }
  // An old toolbar action must not erase an edit already queued for a different actual draft.
  if(state.draft!==action.expected)return state;
  if(action.kind==='undo'){
    if(state.past.length===0)return state;const previous=state.past.at(-1)!;
    return {draft:previous,past:state.past.slice(0,-1),future:[state.draft,...state.future].slice(0,LIMIT)};
  }
  if(state.future.length===0)return state;const next=state.future[0]!;
  return {draft:next,past:[...state.past.slice(-(LIMIT-1)),state.draft],future:state.future.slice(1)};
}
export function useDraftHistory<T>(initial:()=>T){
  const [state,dispatch]=useReducer((state:DraftHistory<T>,action:DraftHistoryAction<T>)=>reduceDraftHistory(state,action),initial,(load):DraftHistory<T>=>({draft:load(),past:[],future:[]}));
  const setDraft:Dispatch<SetStateAction<T>>=useCallback(change=>dispatch({kind:'edit',change}),[dispatch]);
  const undo=useCallback((expected:T)=>dispatch({kind:'undo',expected}),[dispatch]),redo=useCallback((expected:T)=>dispatch({kind:'redo',expected}),[dispatch]);
  return {draft:state.draft,setDraft,undo,redo,pastCount:state.past.length,futureCount:state.future.length};
}
