import {StableId,type AdaptationPlan,type DevelopmentPlan,type DialogueLine,type StoryboardPackage} from '@camery/ir';
import {NATIVE_TREND_FIELDS,NativeTrendSelectorSchema,type NativeTrendSelector} from '@camery/ir/native-trend-source';

export class NativeTrendSourceError extends Error{
  override readonly name='NativeTrendSourceError';
  constructor(readonly code:'INVALID_INPUT'|'NOT_FOUND'|'SOURCE_CHANGED'|'SOURCE_LIMIT'|'STORAGE_FAILED',readonly operation:string){super(`Native trend source ${operation} failed (${code})`);}
}
export interface NativeTrendSourceHeader{
  selector:NativeTrendSelector;label:string;textLength:number;preview:string;episodeId:string|null;voiceKind:DialogueLine['kind']|null;
}
export interface NativeTrendText extends NativeTrendSourceHeader{text:string;start:number;end:number;nextOffset:number|null}
interface NativeSource{selector:NativeTrendSelector;label:string;text:string;episodeId:string|null;voiceKind:DialogueLine['kind']|null}
const SOURCE_LIMIT=20_000,READ_LIMIT=10_000,PREVIEW_LIMIT=160;
const stable=StableId.refine(value=>value.length===26);
const compare=(left:string,right:string)=>left<right?-1:left>right?1:0;
function splitSurrogate(text:string,index:number):boolean{
  if(index<=0||index>=text.length)return false;
  const before=text.charCodeAt(index-1),after=text.charCodeAt(index);
  return before>=0xD800&&before<=0xDBFF&&after>=0xDC00&&after<=0xDFFF;
}
function prefix(text:string,length:number):string{let end=Math.min(text.length,length);if(splitSurrogate(text,end))end--;return text.slice(0,end);}
function checkedText(value:string):string{
  if(typeof value!=='string'||!value.isWellFormed())throw new NativeTrendSourceError('STORAGE_FAILED','native field text');
  return value;
}
function indexById<T extends {id:string}>(values:readonly T[]):Map<string,T>{
  const result=new Map<string,T>();
  for(const value of values){if(result.has(value.id))throw new NativeTrendSourceError('STORAGE_FAILED','native object identity');result.set(value.id,value);}
  return result;
}
function nativeGraph(head:StoryboardPackage){
  return {episodes:indexById(head.episodes),scenes:indexById(head.scenes),beats:indexById(head.beats),lines:indexById(head.lines),characters:indexById(head.characters)};
}
type NativeGraph=ReturnType<typeof nativeGraph>;
function developmentText(plan:DevelopmentPlan,field:string):string{
  switch(field){
    case '/brief/idea':return plan.brief.idea;
    case '/mainline/premise':return plan.mainline.premise;
    case '/mainline/central_conflict':return plan.mainline.central_conflict;
    case '/mainline/stakes':return plan.mainline.stakes;
    case '/mainline/progression':return plan.mainline.progression;
    case '/mainline/resolution':return plan.mainline.resolution;
    default:throw new NativeTrendSourceError('INVALID_INPUT','development field');
  }
}
function adaptationText(plan:AdaptationPlan,field:string):string{
  switch(field){
    case '/adaptation/logline':return plan.adaptation.logline;
    case '/adaptation/promise':return plan.adaptation.promise;
    case '/adaptation/central_conflict':return plan.adaptation.central_conflict;
    case '/recipe/collision':return plan.recipe.collision;
    case '/season_engine/central_question':return plan.season_engine.central_question;
    case '/season_engine/protagonist_goal':return plan.season_engine.protagonist_goal;
    case '/season_engine/opposition':return plan.season_engine.opposition;
    case '/season_engine/repeatable_pressure':return plan.season_engine.repeatable_pressure;
    case '/season_engine/escalation':return plan.season_engine.escalation;
    case '/season_engine/end_state':return plan.season_engine.end_state;
    default:throw new NativeTrendSourceError('INVALID_INPUT','adaptation field');
  }
}
function requireVersion(object:{version:number},selector:NativeTrendSelector):void{
  if(!Number.isSafeInteger(object.version)||object.version<1)throw new NativeTrendSourceError('STORAGE_FAILED','native object version');
  if(object.version!==selector.objectVersion)throw new NativeTrendSourceError('SOURCE_CHANGED','object version');
}
function episodeForScene(graph:NativeGraph,scene:StoryboardPackage['scenes'][number]){
  const episode=graph.episodes.get(scene.episode_id);
  if(!episode)throw new NativeTrendSourceError('STORAGE_FAILED','scene episode ancestry');
  return episode;
}
function sceneForBeat(graph:NativeGraph,beat:StoryboardPackage['beats'][number]){
  const scene=graph.scenes.get(beat.scene_id);
  if(!scene)throw new NativeTrendSourceError('STORAGE_FAILED','beat scene ancestry');
  return scene;
}
function developmentSource(plan:DevelopmentPlan,selector:NativeTrendSelector):NativeSource{
  requireVersion(plan,selector);
  return {selector,label:`开发计划 · ${prefix(plan.title,120)} · ${selector.field}`,text:checkedText(developmentText(plan,selector.field)),episodeId:null,voiceKind:null};
}
function adaptationSource(plan:AdaptationPlan,selector:NativeTrendSelector):NativeSource{
  requireVersion(plan,selector);
  return {selector,label:`改编计划 · ${prefix(plan.adaptation.title,120)} · ${selector.field}`,text:checkedText(adaptationText(plan,selector.field)),episodeId:null,voiceKind:null};
}
function source(head:StoryboardPackage,selector:NativeTrendSelector,providedGraph?:NativeGraph):NativeSource{
  if(selector.collection==='development_plans'){
    const plan='development_plans' in head?indexById(head.development_plans).get(selector.objectId):undefined;
    if(!plan)throw new NativeTrendSourceError('NOT_FOUND','development plan');
    return developmentSource(plan,selector);
  }
  if(selector.collection==='adaptation_plans'){
    const plan='adaptation_plans' in head?indexById(head.adaptation_plans).get(selector.objectId):undefined;
    if(!plan)throw new NativeTrendSourceError('NOT_FOUND','adaptation plan');
    return adaptationSource(plan,selector);
  }
  const graph=providedGraph??nativeGraph(head);
  if(selector.collection==='scenes'){
    const scene=graph.scenes.get(selector.objectId);
    if(!scene)throw new NativeTrendSourceError('NOT_FOUND','formal scene');requireVersion(scene,selector);
    const episode=episodeForScene(graph,scene);
    return {selector,label:`正式场景 · ${prefix(scene.title,120)}`,text:checkedText(scene.script_text),episodeId:episode.id,voiceKind:null};
  }
  if(selector.collection==='beats'){
    const beat=graph.beats.get(selector.objectId);
    if(!beat)throw new NativeTrendSourceError('NOT_FOUND','formal beat');requireVersion(beat,selector);
    const scene=sceneForBeat(graph,beat),episode=episodeForScene(graph,scene);
    return {selector,label:`正式节拍 · ${prefix(scene.title,100)} · ${beat.id}`,text:checkedText(beat.summary),episodeId:episode.id,voiceKind:null};
  }
  const line=graph.lines.get(selector.objectId);
  if(!line)throw new NativeTrendSourceError('NOT_FOUND','formal line');requireVersion(line,selector);
  const beat=graph.beats.get(line.beat_id),speaker=graph.characters.get(line.speaker_id);
  if(!beat||!speaker)throw new NativeTrendSourceError('STORAGE_FAILED','line beat or speaker ancestry');
  const scene=sceneForBeat(graph,beat),episode=episodeForScene(graph,scene);
  return {selector,label:`正式台词 · ${prefix(speaker.name,100)} · ${line.kind}`,text:checkedText(line.text),episodeId:episode.id,voiceKind:line.kind};
}
function header(value:NativeSource):NativeTrendSourceHeader{
  return {selector:{...value.selector},label:value.label,textLength:value.text.length,preview:prefix(value.text,PREVIEW_LIMIT),episodeId:value.episodeId,voiceKind:value.voiceKind};
}

/** Plan fields and formal script fields remain separate, with episode scope derived only from the native graph. */
export function listNativeTrendSources(head:StoryboardPackage,scope:{stage:'proposal'|'screenplay';episodeId?:string}):NativeTrendSourceHeader[]{
  if(!scope||!['proposal','screenplay'].includes(scope.stage)||(scope.episodeId!==undefined&&(!stable.safeParse(scope.episodeId).success||scope.stage!=='screenplay')))throw new NativeTrendSourceError('INVALID_INPUT','list scope');
  const result:NativeTrendSourceHeader[]=[];
  const add=(value:NativeSource)=>{
    if(scope.episodeId!==undefined&&value.episodeId!==scope.episodeId)return;
    if(result.length>=SOURCE_LIMIT)throw new NativeTrendSourceError('SOURCE_LIMIT','source list');
    result.push(header(value));
  };
  if(scope.stage==='proposal'){
    if('development_plans' in head)for(const plan of indexById(head.development_plans).values())for(const field of NATIVE_TREND_FIELDS.development_plans)add(developmentSource(plan,{stage:'proposal',collection:'development_plans',objectId:plan.id,objectVersion:plan.version,field}));
    if('adaptation_plans' in head)for(const plan of indexById(head.adaptation_plans).values())for(const field of NATIVE_TREND_FIELDS.adaptation_plans)add(adaptationSource(plan,{stage:'proposal',collection:'adaptation_plans',objectId:plan.id,objectVersion:plan.version,field}));
  }else{
    const graph=nativeGraph(head);
    if(scope.episodeId!==undefined&&!graph.episodes.has(scope.episodeId))throw new NativeTrendSourceError('NOT_FOUND','episode scope');
    for(const [collection,objects] of [['scenes',graph.scenes],['beats',graph.beats],['lines',graph.lines]] as const){
      const field=NATIVE_TREND_FIELDS[collection][0];
      for(const object of objects.values())add(source(head,{stage:'screenplay',collection,objectId:object.id,objectVersion:object.version,field},graph));
    }
  }
  return result.sort((left,right)=>compare(left.selector.collection,right.selector.collection)||compare(left.selector.objectId,right.selector.objectId)||compare(left.selector.field,right.selector.field));
}

/** Reads one fixed field and exact object version; no command-supplied prose or dynamic property traversal is used. */
export function readNativeTrendSource(head:StoryboardPackage,selector:NativeTrendSelector,start=0,end?:number):NativeTrendText{
  const parsed=NativeTrendSelectorSchema.safeParse(selector);
  if(!parsed.success||!Number.isSafeInteger(start)||start<0||(end!==undefined&&(!Number.isSafeInteger(end)||end<1)))throw new NativeTrendSourceError('INVALID_INPUT','text selection');
  const value=source(head,parsed.data),length=value.text.length;
  if(start>length||splitSurrogate(value.text,start))throw new NativeTrendSourceError('INVALID_INPUT','text start');
  let stop=end??Math.min(start+READ_LIMIT,length);
  if(end===undefined&&splitSurrogate(value.text,stop))stop--;
  if(stop>length||stop<start||(end!==undefined&&stop===start)||stop-start>READ_LIMIT||splitSurrogate(value.text,stop))throw new NativeTrendSourceError('INVALID_INPUT','text end');
  return {...header(value),text:value.text.slice(start,stop),start,end:stop,nextOffset:stop<length?stop:null};
}
