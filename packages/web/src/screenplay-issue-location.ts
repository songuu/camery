import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';

export type ScreenplayIssueLocation=
  |{readonly kind:'title';readonly label:string}
  |{readonly kind:'scene';readonly sceneId:string;readonly label:string}
  |{readonly kind:'beat';readonly sceneId:string;readonly beatId:string;readonly label:string}
  |{readonly kind:'line';readonly sceneId:string;readonly beatId:string;readonly lineId:string;readonly lineIndex:number;readonly label:string}
  |{readonly kind:'continuity';readonly index:number;readonly id:string;readonly label:string}
  |{readonly kind:'structure';readonly field:'openingHook'|'closingHook'|'modules';readonly index:number|null;readonly label:string}
  |{readonly kind:'context';readonly section:'structure'|'continuity';readonly label:string}
  |{readonly kind:'json';readonly label:string};
export interface ScreenplayIssueFocus{readonly sequence:number;readonly draftText:string;readonly issueId:string;readonly path:string;readonly location:ScreenplayIssueLocation}
export interface ScreenplayContinuityFocus{readonly sequence:number;readonly index:number|null;readonly id:string|null}
export function screenplayDraftIdsUnique(draft:ScreenplayDraft):boolean{const ids=draft.scenes.flatMap(row=>[row.id,...row.beats.flatMap(beat=>[beat.id,...beat.lines.map(line=>line.id)])]);return new Set(ids).size===ids.length;}
function index(value:string|undefined):number|null{if(value===undefined||!/^(0|[1-9][0-9]*)$/.test(value))return null;const result=Number(value);return Number.isSafeInteger(result)?result:null;}
/** Paths are the rule producer's grammar, not executable pointers or local-ID lookups in another draft. */
export function screenplayIssueLocation(draft:ScreenplayDraft,path:string):ScreenplayIssueLocation|null{
  if(!screenplayDraftIdsUnique(draft))return {kind:'json',label:'局部 ID 重复，请在整稿 JSON 中按原路径明确修正'};
  if(path==='/title')return {kind:'title',label:'剧本标题'};
  if(path==='/episodeId')return {kind:'json',label:'整稿 JSON 的分集身份；编辑器不改派分集'};
  if(/^\/(?:openingHook|closingHook)(?:\/(?:beatId|type|reason))?$/.test(path)){const field=path.split('/')[1] as 'openingHook'|'closingHook';return {kind:'structure',field,index:null,label:field==='openingHook'?'开场钩子编辑区':'集末卡点编辑区'};}
  if(path==='/modules')return {kind:'structure',field:'modules',index:null,label:'首集模块映射区'};
  const module=/^\/modules\/(0|[1-9][0-9]*)(?:\/moduleId|\/beatIds(?:\/(0|[1-9][0-9]*))?)?$/.exec(path);
  if(module){const at=index(module[1]),part=index(module[2]);if(at===null||!draft.modules[at]||part!==null&&part>=draft.modules[at]!.beatIds.length)return null;return {kind:'structure',field:'modules',index:at,label:`第 ${at+1} 项模块映射`};}
  if(path==='/continuity')return {kind:'context',section:'continuity',label:'四账声明整体；未选择某一声明'};
  const reducer=/^\/continuity\/events\.(0|[1-9][0-9]*)$/.exec(path);
  const declaration=/^\/continuity\/(0|[1-9][0-9]*)(?:\/(?:id|op|factId|threadId|kind|text|characterId|summary|payoffEpisodeId|source|value|evidence)(?:\/[A-Za-z0-9_]+)*)?$/.exec(path);
  if(reducer||declaration){const at=index((reducer??declaration)![1]),event=at===null?null:draft.continuity[at];return event&&at!==null?{kind:'continuity',index:at,id:event.id,label:`第 ${at+1} 项四账候选声明`}:null;}
  if(/^\/continuity\/ledger(?:\.|\/|$)/.test(path))return {kind:'context',section:'continuity',label:'四账演算结果或前账问题；该索引不是本稿声明索引'};
  if(/^\/(?:rules|outline|episode)(?:\/|$)/.test(path))return {kind:'context',section:'structure',label:'冻结写作上下文；请明确读取原结构要求并核对，不改写原配置'};
  const parts=path.split('/');if(parts[0]!==''||parts[1]!=='scenes')return null;const si=index(parts[2]),scene=si===null?undefined:draft.scenes[si];if(!scene)return null;
  if(parts.length===3||parts.length===4&&['title','locationId','characterIds','startState','endState'].includes(parts[3]!))return {kind:'scene',sceneId:scene.id,label:`第 ${si!+1} 场`};
  if(parts[3]==='id'&&parts.length===4)return {kind:'json',label:'场景 local ID；请在整稿 JSON 中明确修正关联引用'};
  if(parts[3]==='characterIds'&&parts.length===5){const at=index(parts[4]);return at!==null&&at<scene.characterIds.length?{kind:'scene',sceneId:scene.id,label:`第 ${si!+1} 场参与角色`}:null;}
  if(parts[3]!=='beats')return null;const bi=index(parts[4]),beat=bi===null?undefined:scene.beats[bi];if(!beat)return null;
  if(parts.length===5)return {kind:'beat',sceneId:scene.id,beatId:beat.id,label:`第 ${si!+1} 场，第 ${bi!+1} 拍`};
  if(parts[5]==='id'&&parts.length===6)return {kind:'json',label:'节拍 local ID；请在整稿 JSON 中明确修正关联引用'};
  if(['kind','summary','plannedPause','origin','outlineBeatIds'].includes(parts[5]!)){
    const tail=parts.slice(5).join('/');if(!/^(?:kind|summary|plannedPause(?:\/(?:minMs|maxMs))?|outlineBeatIds(?:\/(?:0|[1-9][0-9]*))?|origin(?:\/(?:kind|reason)|\/citations(?:\/(?:0|[1-9][0-9]*)(?:\/(?:referenceId|relationship|quote))?)?)?)$/.test(tail))return null;
    if(parts[5]==='outlineBeatIds'&&parts.length===7){const at=index(parts[6]);if(at===null||at>=beat.outlineBeatIds.length)return null;}
    if(parts[5]==='origin'&&parts[6]==='citations'&&parts.length>=8){const at=index(parts[7]);if(at===null||at>=beat.origin.citations.length)return null;}
    return {kind:'beat',sceneId:scene.id,beatId:beat.id,label:`第 ${si!+1} 场，第 ${bi!+1} 拍`};
  }
  if(parts[5]!=='lines')return null;
  if(parts.length===6)return {kind:'beat',sceneId:scene.id,beatId:beat.id,label:`第 ${si!+1} 场，第 ${bi!+1} 拍的台词区`};
  const li=index(parts[6]),line=li===null?undefined:beat.lines[li];if(!line||parts.length!==7&&!(parts.length===8&&['id','speakerId','kind','text','delivery'].includes(parts[7]!)))return null;
  if(parts[7]==='id')return {kind:'json',label:'台词 local ID；请在整稿 JSON 中明确修正关联引用'};
  return {kind:'line',sceneId:scene.id,beatId:beat.id,lineId:line.id,lineIndex:li!,label:`第 ${si!+1} 场，第 ${bi!+1} 拍，第 ${li!+1} 句`};
}
