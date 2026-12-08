import type {OutlineOutput,OutlineIssue} from '@camery/script/outline';

export type OutlineEditorPath=readonly (string|number)[];
export type OutlineEditorSection='adaptation'|'recipe'|'characters'|'beats'|'episodes'|'assets'|'plotUnits'|'seasonEngine';
export interface OutlineIssueLocation{readonly section:OutlineEditorSection;readonly tokens:OutlineEditorPath;readonly label:string}
export interface OutlineIssueFocus{readonly sequence:number;readonly output:OutlineOutput;readonly recordKey:string;readonly variant:'draft'|'candidate'|'reviewed';readonly issueId:string;readonly issuePath:string;readonly location:OutlineIssueLocation}
const sections:Record<OutlineEditorSection,string>={adaptation:'改编说明',recipe:'题材配方',characters:'人物表',beats:'节拍表',episodes:'分集梗概',assets:'资产规划清单',plotUnits:'PlotUnit',seasonEngine:'季冲突引擎'};
const fields:Record<string,string>={openingHook:'开场钩子',cliffhanger:'集末悬念',stakes:'代价与赌注',emotionIntensity:'情绪强度',ablations:'题材抽离测试',beatIds:'关联节拍',characterIds:'涉及人物',sourceRefIds:'来源引用',order:'集内顺序'};
const referenceArrays=new Set(['sourceRefIds','characterIds','beatIds','affectedBeatIds','episodeNumbers','plotUnitIds','auxiliaryGenres']);
export const outlineEditorPathKey=(path:OutlineEditorPath)=>JSON.stringify(path);
export function outlineEditorPathPrefix(parent:OutlineEditorPath,child:OutlineEditorPath):boolean{return parent.length<=child.length&&parent.every((part,index)=>part===child[index]);}
function own(value:unknown,key:string):{readonly value:unknown}|null{if(value===null||typeof value!=='object')return null;const descriptor=Object.getOwnPropertyDescriptor(value,key);return descriptor&&'value'in descriptor?{value:descriptor.value}:null;}
/** Resolve only own data in known editor sections; reducer aliases are handled explicitly, never by nearest-match guessing. */
export function outlineIssueLocation(output:OutlineOutput,input:string):OutlineIssueLocation|null{
  if(input.length===0||input.length>2048)return null;
  let path=input;
  const scalar=/^(episodes\.(?:0|[1-9][0-9]*)\.(?:openingHook|stakes|cliffhanger)\.beatId|assets\.(?:0|[1-9][0-9]*)\.characterId)\.0$/.exec(path);if(scalar)path=scalar[1]!;
  const order=/^episodes\.(0|[1-9][0-9]*)\.beatOrder$/.exec(path);
  if(order){const at=Number(order[1]),episode=Number.isSafeInteger(at)?output.episodes[at]:undefined;if(!episode)return null;return {section:'beats',tokens:['beats'],label:`第 ${episode.number} 集的节拍顺序，请核对节拍表中该集的全部条目`};}
  const parts=path.split('.');const section=parts[0] as OutlineEditorSection;if(!Object.getOwnPropertyDescriptor(sections,section))return null;
  const tokens:(string|number)[]=[];let value:unknown=output;
  for(const part of parts){
    if(Array.isArray(value)){if(!/^(0|[1-9][0-9]*)$/.test(part))return null;const at=Number(part);if(!Number.isSafeInteger(at)||at>=value.length)return null;tokens.push(at);value=value[at];}
    else{if(!/^[A-Za-z][A-Za-z0-9]*$/.test(part))return null;const field=own(value,part);if(!field)return null;tokens.push(part);value=field.value;}
  }
  // Selected reference chips have one fieldset marker. Their numeric suffix is not a pageable editor row.
  if(typeof tokens.at(-1)==='number'&&referenceArrays.has(String(tokens.at(-2))))tokens.pop();
  const row=typeof tokens[1]==='number'?tokens[1]:null,episode=section==='episodes'&&row!==null?output.episodes[row]:null;
  const tail=tokens.at(-1),label=`${sections[section]}${episode?` · 第 ${episode.number} 集（第 ${row!+1} 项）`:row!==null?` · 第 ${row+1} 项`:''}${typeof tail==='string'&&tail!==section?` · ${fields[tail]??tail}`:''}`;
  return {section,tokens,label};
}
/** Window findings retain their original issue path; additional targets are only actual uniquely numbered episodes. */
export function outlineIssueLocations(output:OutlineOutput,issue:Pick<OutlineIssue,'code'|'path'|'episodeNumbers'>):readonly OutlineIssueLocation[]{
  const first=outlineIssueLocation(output,issue.path);if(!first)return [];
  const result=[first],field=issue.code==='REPEATED_CLIFFHANGER'?'cliffhanger':issue.code==='LOW_EMOTION'?'emotionIntensity':null;
  if(!field||!new RegExp(`^episodes\\.(0|[1-9][0-9]*)\\.${field}$`).test(issue.path))return result;
  const seen=new Set([outlineEditorPathKey(first.tokens)]);
  for(const number of issue.episodeNumbers){const matches=output.episodes.map((episode,index)=>({episode,index})).filter(row=>row.episode.number===number);if(matches.length!==1)continue;const location=outlineIssueLocation(output,`episodes.${matches[0]!.index}.${field}`);if(location&&!seen.has(outlineEditorPathKey(location.tokens))){seen.add(outlineEditorPathKey(location.tokens));result.push(location);}}
  return result;
}
