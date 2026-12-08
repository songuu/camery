import type {GenerationTaskEventFrame,GenerationTaskEventCursor,GenerationTaskEventHint} from '@camery/ir/generation-task-events';
import type {GenerationTaskSnapshot} from '@camery/ir/generation-tasks';
import {assertTaskSnapshotContinues} from '../generation/generation-task-data.js';
import {jsonEqual} from '@camery/ir/storyboard-native-match';

export interface TaskEventState{sessionId:string;sequence:number;frameDigest:string|null;snapshot:GenerationTaskSnapshot;cursor:GenerationTaskEventCursor|null;events:GenerationTaskEventHint[];needsSync:boolean;ended:boolean;denied:boolean}
export function startTaskEventState(sessionId:string,snapshot:GenerationTaskSnapshot,cursor:GenerationTaskEventCursor|null):TaskEventState{return {sessionId,sequence:0,frameDigest:null,snapshot,cursor,events:[],needsSync:false,ended:false,denied:false};}
/** Events are hints. Only complete authorized snapshots advance the independent task dimensions. */
export function reduceTaskEvent(state:TaskEventState,frame:GenerationTaskEventFrame):TaskEventState{
  if(frame.sessionId!==state.sessionId||frame.sequence<state.sequence)return state;
  if(frame.sequence===state.sequence)return frame.digest===state.frameDigest?state:{...state,needsSync:true,ended:true};
  if(state.ended||frame.sequence!==state.sequence+1||state.sequence===0&&frame.kind!=='snapshot')return {...state,needsSync:true,ended:true};
  const next={...state,sequence:frame.sequence,frameDigest:frame.digest};
  if(!jsonEqual(frame.scope,state.snapshot.scope)||frame.generationId!==state.snapshot.job.generationId||frame.operationId!==state.snapshot.job.operationId||frame.requestDigest!==state.snapshot.job.requestDigest)return {...next,needsSync:true,ended:true};
  if(frame.kind==='access_revoked')return {...next,denied:true,ended:true,cursor:null,events:[]};if(frame.kind==='unavailable')return {...next,needsSync:true,ended:true};
  if(frame.kind==='snapshot'||frame.kind==='change'){
    try{assertTaskSnapshotContinues(state.snapshot,frame.snapshot);}catch{return {...next,needsSync:true,ended:true};}
    if(frame.kind==='change'&&state.cursor&&(BigInt(frame.cursor.durableEventId)<BigInt(state.cursor.durableEventId)||BigInt(frame.cursor.progressRevision)<BigInt(state.cursor.progressRevision)))return {...next,needsSync:true,ended:true};
    const history=frame.kind==='snapshot'&&frame.reason!=='connected'?[]:state.events,events=new Map(history.map(event=>[event.id,event]));for(const event of frame.events){const old=events.get(event.id);if(old&&!jsonEqual(old,event))return {...next,needsSync:true,ended:true};events.set(event.id,event);}
    return {...next,snapshot:frame.snapshot,cursor:frame.cursor,events:[...events.values()].sort((left,right)=>BigInt(left.id)<BigInt(right.id)?-1:BigInt(left.id)>BigInt(right.id)?1:0).slice(-32)};
  }
  if(!state.cursor||frame.cursor.stateDigest!==state.cursor.stateDigest||frame.cursor.durableEventId!==state.cursor.durableEventId||frame.cursor.progressRevision!==state.cursor.progressRevision)return {...next,needsSync:true,ended:true};
  return {...next,cursor:frame.cursor,ended:frame.kind==='end'};
}
