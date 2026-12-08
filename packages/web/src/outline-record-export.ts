import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {OutlineRunViewSchema,type OutlineRunView} from '@camery/script/outline/http';
import type {OutlineOutput} from '@camery/script/outline/contracts';

export type OutlineExportVariant='candidate'|'reviewed';
export type OutlineExportFormat='text'|'episodes_csv';
export interface OutlineExportScope{tenantId:string;projectKey:string}
const Scope=z.strictObject({tenantId:z.string().min(1).max(512),projectKey:z.string().min(1).max(512)});
const MAX_EXPORT_BYTES=8_388_608;
export class OutlineExportError extends Error{
  override readonly name='OutlineExportError';
  constructor(readonly code:'INVALID_RECORD'|'UNAVAILABLE_VARIANT'|'INPUT_LIMIT'){
    super(`Outline stored record export failed (${code})`);
  }
}

/** Only the stored record is an input: the editable local draft cannot become a reviewed export. */
function capture(scope:OutlineExportScope,input:OutlineRunView,variant:OutlineExportVariant){
  let owner:OutlineExportScope,view:OutlineRunView;
  try{owner=Scope.parse(snapshotJson(scope,4096));view=OutlineRunViewSchema.parse(input);}
  catch{throw new OutlineExportError('INVALID_RECORD');}
  const candidate=view.candidate,review=view.review;
  if(!candidate||view.candidateDigest!==candidate.digest||review!==null&&review.candidateDigest!==candidate.digest||view.briefId!==view.brief.briefId||view.briefRevision!==view.brief.revision)throw new OutlineExportError('INVALID_RECORD');
  if(variant!=='candidate'&&variant!=='reviewed'||variant==='reviewed'&&review?.status!=='reviewed')throw new OutlineExportError('UNAVAILABLE_VARIANT');
  const output=variant==='reviewed'&&review?.status==='reviewed'?review.output:candidate.output;
  const report=variant==='reviewed'&&review?.status==='reviewed'?review.report:candidate.report;
  const decision=review===null?null:review.status==='reviewed'
    ?{status:review.status,digest:review.digest,candidateDigest:review.candidateDigest,actorId:review.actorId,at:review.at,ablations:review.ablations,waivers:review.waivers}
    :review;
  const metadata={schema:'camery.outline-readable-export/v1',scope:owner,runId:view.runId,runDigest:view.runDigest,createdAt:view.createdAt,variant,candidateDigest:candidate.digest,review:decision,observedState:view.state,sourceChanged:view.sourceChanged,brief:view.brief,source:{descriptor:view.source.descriptor,digest:view.source.digest,references:view.source.references},report,
    boundary:{kind:'stored_planning_output',sourceMaterial:'not_included',nativeAdoptionProof:'not_loaded',handoffProof:'not_loaded',timing:'authored_estimates',legalSignoff:'not_loaded'}};
  return {owner,view,output,metadata};
}

const labels:Record<string,string>={
  title:'标题',logline:'一句话故事',audience:'目标受众',promise:'叙事承诺',centralConflict:'核心冲突',decisions:'改编取舍',id:'原 ID',action:'取舍操作',reason:'理由',sourceRefIds:'来源引用 ID',mainGenre:'主要题材',auxiliaryGenres:'辅助题材',collision:'题材碰撞',signatureScenes:'标志场景',description:'描述',beatIds:'节拍引用 ID（原顺序）',failureModes:'失败模式',ablations:'抽离分析',genre:'题材',affectedBeatIds:'受影响节拍 ID',removalEffect:'抽离影响',mainlineSurvives:'主线是否仍成立',name:'名称',function:'人物功能',desire:'欲望',obstacle:'障碍',arc:'人物弧光',origin:'创作来源',kind:'类型',episodeNumber:'声明所属集号',order:'声明节拍顺序',characterIds:'人物引用 ID',goal:'目标',conflict:'冲突',turn:'转折',consequence:'后果',number:'集号',synopsis:'分集梗概',openingHook:'开场钩子',type:'类型',text:'原文',beatId:'节拍引用 ID',estimatedSecond:'估计秒数（非实测）',stakes:'赌注',cliffhanger:'集尾卡点',emotionIntensity:'情绪强度（规划值）',paidBreakpoint:'付费卡点计划',narrativeRole:'叙事作用',characterId:'关联人物 ID',propStates:'道具状态计划',before:'之前',after:'之后',episodeNumbers:'分集引用号',pressure:'压力',escalation:'升级',reversal:'反转',release:'释放',nextCrisis:'下一危机',centralQuestion:'全季核心问题',protagonistGoal:'主角目标',opposition:'对抗力量',repeatablePressure:'可重复压力',endState:'终局状态',plotUnitIds:'PlotUnit 引用 ID',
};
const sections:ReadonlyArray<readonly [keyof OutlineOutput,string]>=[['adaptation','01 / 改编方案'],['recipe','02 / 题材配方'],['characters','03 / 人物小传'],['beats','04 / 故事节拍'],['episodes','05 / 分集地图'],['assets','06 / 资产规划'],['plotUnits','07 / PlotUnit'],['seasonEngine','08 / 季引擎']];
function readable(value:unknown,indent=''):string[]{
  if(Array.isArray(value))return value.length===0?[`${indent}[]`]:value.flatMap((item,index)=>[`${indent}[原数组位置 ${index+1}]`,...readable(item,`${indent}  `)]);
  if(value!==null&&typeof value==='object')return Object.entries(value).flatMap(([key,item])=>[
    `${indent}${labels[key]??key} (${key})${item!==null&&typeof item==='object'?':':`: ${typeof item==='string'?item:JSON.stringify(item)}`}`,
    ...(item!==null&&typeof item==='object'?readable(item,`${indent}  `):[]),
  ]);
  return [`${indent}${typeof value==='string'?value:JSON.stringify(value)}`];
}
function blob(parts:string[],type:string):Blob{
  const result=new Blob(parts,{type});if(result.size>MAX_EXPORT_BYTES)throw new OutlineExportError('INPUT_LIMIT');return result;
}

/** All eight original sections are emitted, independent of the visible editor tab, filters or draft. */
export function exportOutlineRecordText(scope:OutlineExportScope,input:OutlineRunView,variant:OutlineExportVariant):Blob{
  const {owner,view,output,metadata}=capture(scope,input,variant);
  const header=[`CAMERY / 已存五件套可读副本`,`项目：${owner.projectKey}`,`原运行：${view.runId}`,`导出正文：${variant==='candidate'?'原候选':'实际已存人改结果'}`,`原运行摘要：${view.runDigest}`,`原候选摘要：${view.candidate!.digest}`,`原人审摘要：${view.review?.digest??'无已存人审'}`,`原来源变化标记：${view.sourceChanged}`,`正文仅为已存规划；钩子秒数、情绪及付费点沿原声明。`,`原生采用与交接证明、法务签核未加载；完整来源材料不在此文件内。`,`当前本地未保存编辑稿不包含在本文件中。`,``];
  const body=sections.flatMap(([key,title])=>[title,...readable(output[key]),'']);
  // The appendix retains exact strings/newlines/enum values alongside the readable labels.
  return blob(['\uFEFF',header.join('\n'),'\n',body.join('\n'),'\n原记录信息（含原报告及完整已存审阅理由）\n',JSON.stringify(metadata,null,2),'\n\n精确正文 JSON（原字段、数组顺序及引用）\n',JSON.stringify(output,null,2),'\n'],'text/plain;charset=utf-8');
}

const columns=['record_type','tenant_id','project_key','run_id','run_digest','variant','candidate_digest','review_digest','review_status','source_changed','episode_index','episode_number','title','title_json','synopsis','synopsis_json','beat_ids_json','opening_hook_json','stakes_json','cliffhanger_json','emotion_intensity','paid_breakpoint','beat_index','beat_id','declared_beat_order','goal','goal_json','conflict','conflict_json','turn','turn_json','consequence','consequence_json','character_ids_json','origin_json','exact_record_json'] as const;
type Column=typeof columns[number];
type Cells=Partial<Record<Column,string|number|boolean>>;
// Match the existing line-book CSV convention; JSON columns retain unprefixed authored strings.
function cell(value:string|number|boolean):string{
  // oxlint-disable-next-line eslint/no-control-regex -- CSV formula-injection neutralization must inspect leading control characters.
  const original=String(value),inert=/^[\s\u0000-\u001f]*[=+\-@]/u.test(original)||/^[\t\r\n]/u.test(original)?`'${original}`:original;
  return `"${inert.replaceAll('"','""')}"`;
}
/** Episode and beat rows preserve their own arrays; never invent a joined beat from a dangling reference. */
export function exportOutlineEpisodesCsv(scope:OutlineExportScope,input:OutlineRunView,variant:OutlineExportVariant):Blob{
  const {owner,view,output,metadata}=capture(scope,input,variant);
  const common:Cells={tenant_id:owner.tenantId,project_key:owner.projectKey,run_id:view.runId,run_digest:view.runDigest,variant,candidate_digest:view.candidate!.digest,review_digest:view.review?.digest??'',review_status:view.review?.status??'not_reviewed',source_changed:view.sourceChanged};
  const rows=['\uFEFF'+columns.map(cell).join(',')+'\r\n'],encoder=new TextEncoder();let bytes=encoder.encode(rows[0]!).byteLength;
  const append=(fields:Cells)=>{
    const row=columns.map(column=>cell(fields[column]??common[column]??'')).join(',')+'\r\n';
    bytes+=encoder.encode(row).byteLength;if(bytes>MAX_EXPORT_BYTES)throw new OutlineExportError('INPUT_LIMIT');rows.push(row);
  };
  append({record_type:'source',exact_record_json:JSON.stringify(metadata)});
  output.episodes.forEach((episode,index)=>append({record_type:'episode',episode_index:index+1,episode_number:episode.number,title:episode.title,title_json:JSON.stringify(episode.title),synopsis:episode.synopsis,synopsis_json:JSON.stringify(episode.synopsis),beat_ids_json:JSON.stringify(episode.beatIds),opening_hook_json:JSON.stringify(episode.openingHook),stakes_json:JSON.stringify(episode.stakes),cliffhanger_json:JSON.stringify(episode.cliffhanger),emotion_intensity:episode.emotionIntensity,paid_breakpoint:episode.paidBreakpoint,exact_record_json:JSON.stringify(episode)}));
  output.beats.forEach((beat,index)=>append({record_type:'beat',beat_index:index+1,episode_number:beat.episodeNumber,beat_id:beat.id,declared_beat_order:beat.order,goal:beat.goal,goal_json:JSON.stringify(beat.goal),conflict:beat.conflict,conflict_json:JSON.stringify(beat.conflict),turn:beat.turn,turn_json:JSON.stringify(beat.turn),consequence:beat.consequence,consequence_json:JSON.stringify(beat.consequence),character_ids_json:JSON.stringify(beat.characterIds),origin_json:JSON.stringify(beat.origin),exact_record_json:JSON.stringify(beat)}));
  return blob(rows,'text/csv;charset=utf-8');
}

export function downloadOutlineRecord(scope:OutlineExportScope,view:OutlineRunView,variant:OutlineExportVariant,format:OutlineExportFormat):void{
  const file=format==='text'?exportOutlineRecordText(scope,view,variant):exportOutlineEpisodesCsv(scope,view,variant),url=URL.createObjectURL(file);
  try{const anchor=document.createElement('a');anchor.href=url;anchor.download=`outline-${variant}-${format==='text'?'five-piece.txt':'episodes.csv'}`;anchor.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
