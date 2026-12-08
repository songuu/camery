import type {OutlineOutput} from '@camery/script/outline/contracts';

export interface OutlineAblationBeat{index:number;beat:OutlineOutput['beats'][number]}
export interface OutlineAblationEpisodeUse{episodeIndex:number;episode:OutlineOutput['episodes'][number];role:'beat'|'opening'|'stakes'|'cliffhanger';path:string}
export interface OutlineAblationIndex{beats:Map<string,OutlineAblationBeat[]>;episodes:Map<string,OutlineAblationEpisodeUse[]>}
function append<T>(index:Map<string,T[]>,id:string,value:T){const rows=index.get(id);if(rows)rows.push(value);else index.set(id,[value]);}

/** Index exact references once; duplicate IDs and duplicate uses remain separate original positions. */
export function indexOutlineAblationReading(output:OutlineOutput):OutlineAblationIndex{
  const beats=new Map<string,OutlineAblationBeat[]>(),episodes=new Map<string,OutlineAblationEpisodeUse[]>();
  output.beats.forEach((beat,index)=>append(beats,beat.id,{index,beat}));
  output.episodes.forEach((episode,episodeIndex)=>{
    episode.beatIds.forEach((id,at)=>append(episodes,id,{episodeIndex,episode,role:'beat',path:`/episodes/${episodeIndex}/beatIds/${at}`}));
    append(episodes,episode.openingHook.beatId,{episodeIndex,episode,role:'opening',path:`/episodes/${episodeIndex}/openingHook/beatId`});
    append(episodes,episode.stakes.beatId,{episodeIndex,episode,role:'stakes',path:`/episodes/${episodeIndex}/stakes/beatId`});
    append(episodes,episode.cliffhanger.beatId,{episodeIndex,episode,role:'cliffhanger',path:`/episodes/${episodeIndex}/cliffhanger/beatId`});
  });
  return {beats,episodes};
}
