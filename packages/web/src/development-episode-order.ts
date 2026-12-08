import type {EpisodeOutput} from '@camery/script/contracts';

export interface DevelopmentEpisodeOrderRow{fromIndex:number;toIndex:number;numberBefore:number;numberAfter:number;title:string}
export interface DevelopmentEpisodeOrder{output:EpisodeOutput;rows:DevelopmentEpisodeOrderRow[]}
/** Reordering and numbering are one explicit local edit; all authored content and references remain intact. */
export function reorderDevelopmentEpisodes(output:EpisodeOutput,from:number,to:number):DevelopmentEpisodeOrder|null{
  const count=output.episodes.length;
  if(count<2||count>100||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<0||from>=count||to>=count||from===to)return null;
  const ordered=output.episodes.map((episode,fromIndex)=>({episode,fromIndex})),item=ordered.splice(from,1)[0]!;ordered.splice(to,0,item);
  return {output:{...output,episodes:ordered.map(({episode},index)=>({...episode,number:index+1}))},rows:ordered.map(({episode,fromIndex},toIndex)=>({fromIndex,toIndex,numberBefore:episode.number,numberAfter:toIndex+1,title:episode.title}))};
}
