import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import type {previewShotRevisions} from '@camery/ir/shot-revision';

export const storyboardPin=(row:{id:string;version:number})=>row.id+'/'+row.version;
export function groupStoryboardRows<T>(rows:readonly T[],identity:(row:T)=>string){const groups=new Map<string,T[]>();for(const row of rows){const id=identity(row),list=groups.get(id)??[];list.push(row);groups.set(id,list);}return groups;}
/** All views share the same object references and exact time spans; no display number becomes an identity. */
export function projectStoryboardRows(value:StoryboardWorkbench,draft:ReturnType<typeof previewShotRevisions>|null=null,changed:ReadonlySet<string>=new Set()){
  const source=value.rhythm.source,originals=new Map(source.shots.map(row=>[row.id,row])),shots=new Map((draft?.shots??source.shots).map(row=>[row.id,row])),scenes=new Map(source.scenes.map(row=>[row.id,row])),beats=new Map(value.beats.map(row=>[row.id,row])),panels=groupStoryboardRows(value.panels,row=>row.shot_id),takes=groupStoryboardRows(value.takes,row=>row.shot_id),lines=groupStoryboardRows(value.lines,row=>row.beat_id),locks=groupStoryboardRows(value.locks,row=>row.target);
  return (draft?.spans??value.rhythm.spans).map(span=>{const shot=shots.get(span.shot.id)!;return {ref:span.shot,shot,originalShot:originals.get(shot.id)!,draft:changed.has(shot.id),span,scene:scenes.get(shot.scene_id)!,beats:shot.beat_refs.map(id=>beats.get(id)!),lines:shot.beat_refs.flatMap(id=>lines.get(id)??[]),panels:panels.get(shot.id)??[],takes:takes.get(shot.id)??[],locks:locks.get(shot.id)??[]};});
}
export type StoryboardViewRow=ReturnType<typeof projectStoryboardRows>[number];
