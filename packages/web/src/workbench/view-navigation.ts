import type {StoryboardViewRow} from './projection.js';

export const STORYBOARD_VIEW_PAGE_SIZE=30;
/** Page addresses follow this presentation's actual order, including local moves and the explicit scene range. */
export function linkedStoryboardTargets(rows:readonly StoryboardViewRow[],selected:ReadonlySet<string>){
  return rows.flatMap((row,index)=>selected.has(row.ref.id)?[{row,index,page:Math.floor(index/STORYBOARD_VIEW_PAGE_SIZE)}]:[]);
}
