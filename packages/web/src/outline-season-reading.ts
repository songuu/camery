import type {OutlineOutput} from '@camery/script/outline/contracts';

export interface OutlineSeasonUnit{index:number;unit:OutlineOutput['plotUnits'][number]}
export interface OutlineSeasonEpisode{index:number;episode:OutlineOutput['episodes'][number]}
export interface OutlineSeasonBeat{index:number;beat:OutlineOutput['beats'][number]}
export interface OutlineSeasonIndex{units:Map<string,OutlineSeasonUnit[]>;episodes:Map<number,OutlineSeasonEpisode[]>;beats:Map<string,OutlineSeasonBeat[]>;engineUses:Map<string,number[]>}
function add<K,T>(index:Map<K,T[]>,key:K,value:T){const rows=index.get(key);if(rows)rows.push(value);else index.set(key,[value]);}
export function outlineSeasonEpisodeNumber(value:number):boolean{return Number.isSafeInteger(value)&&value>=1&&value<=100;}
/** Declared episode numbers are exact references, never an inferred inclusive interval. */
export function indexOutlineSeasonReading(output:OutlineOutput):OutlineSeasonIndex{
  const index:OutlineSeasonIndex={units:new Map(),episodes:new Map(),beats:new Map(),engineUses:new Map()};
  output.plotUnits.forEach((unit,position)=>add(index.units,unit.id,{index:position,unit}));
  output.episodes.forEach((episode,position)=>{if(outlineSeasonEpisodeNumber(episode.number))add(index.episodes,episode.number,{index:position,episode});});
  output.beats.forEach((beat,position)=>add(index.beats,beat.id,{index:position,beat}));
  output.seasonEngine.plotUnitIds.forEach((id,position)=>{if(id!=='')add(index.engineUses,id,position);});
  return index;
}
