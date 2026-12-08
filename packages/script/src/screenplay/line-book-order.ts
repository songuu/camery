import {ScreenplayError,type ScreenplayLineBook} from './contracts.js';

type Group=ScreenplayLineBook['speakers'][number];
export interface ScreenplayOrderedLine {group:Group;line:Group['lines'][number]}

/** Keep identity and order checks identical across readable line-book formats. */
export function screenplayLineBookEntries(book:ScreenplayLineBook,operation:string):ScreenplayOrderedLine[]{
  const invalid=(path:string):never=>{throw new ScreenplayError('INVALID_REFERENCE',operation,path);};
  if(book.lineCount!==book.order.length)invalid('lineCount');
  const speakers=new Set<string>(),lines=new Map<string,ScreenplayOrderedLine>();
  for(const group of book.speakers){
    if(speakers.has(group.character.id))invalid('speakers');speakers.add(group.character.id);
    for(const line of group.lines){
      if(lines.has(line.id)||lines.size>=book.lineCount)invalid('lines');
      if(line.lipSync!==(line.kind==='on_screen'?'eligible_if_visible':'never'))invalid('lipSync');
      lines.set(line.id,{group,line});
    }
  }
  if(lines.size!==book.lineCount)invalid('lines');
  const seen=new Set<string>();
  return book.order.map((id,index)=>{
    const item=lines.get(id);if(!item||seen.has(id)||item.line.sequence!==index+1)return invalid('order');
    seen.add(id);return item;
  });
}
