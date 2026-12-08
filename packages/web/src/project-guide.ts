import {ApiError,type ApiClient} from './api.js';

export type ProjectGuideRoute='adaptation'|'original'|'adopted';
export type ProjectGuideDestination='sources'|'bible'|'development'|'outline'|'crew'|'shootability'|'formal-script'|'editorial'|'versions';
export type GuideRead<T>={readonly status:'read';readonly value:T}|{readonly status:'unavailable';readonly code:string};
type GuideReadMethod='list'|'bibleList'|'developmentList'|'outlineList'|'getWorkbenchState'|'screenplayProductionCapabilities'|'qualityLaunchCapabilities'|'complianceLaunchCapabilities';
type Result<K extends GuideReadMethod>=Awaited<ReturnType<ApiClient[K]>>;
export interface ProjectGuideObservation{
  readonly receivedAt:string;
  readonly sources:GuideRead<Result<'list'>>;
  readonly bible:GuideRead<Result<'bibleList'>>;
  readonly development:GuideRead<Result<'developmentList'>>;
  readonly outline:GuideRead<Result<'outlineList'>>;
  readonly formal:GuideRead<Result<'getWorkbenchState'>>;
  readonly production:GuideRead<Result<'screenplayProductionCapabilities'>>;
  readonly quality:GuideRead<Result<'qualityLaunchCapabilities'>>;
  readonly compliance:GuideRead<Result<'complianceLaunchCapabilities'>>;
}
export interface ProjectGuideStep{readonly id:string;readonly number:string;readonly title:string;readonly description:string;readonly destination:ProjectGuideDestination;readonly action:string;readonly observation:string;readonly state:'not_read'|'observed'|'unavailable'}
function captured<T>(result:PromiseSettledResult<T>):GuideRead<T>{return result.status==='fulfilled'?{status:'read',value:result.value}:{status:'unavailable',code:result.reason instanceof ApiError?result.reason.code:'READ_FAILED'};}
/** All ports are existing reads. Independent replies describe observations, never one atomic project completion. */
export async function readProjectGuide(client:ApiClient,projectId:string,signal:AbortSignal):Promise<ProjectGuideObservation>{
  const results=await Promise.allSettled([client.list(projectId,undefined,signal),client.bibleList(projectId,undefined,signal),client.developmentList(projectId,undefined,signal),client.outlineList(projectId,undefined,signal),client.getWorkbenchState(projectId,signal),client.screenplayProductionCapabilities(projectId,signal),client.qualityLaunchCapabilities(projectId,signal),client.complianceLaunchCapabilities(projectId,signal)] as const);
  // Losing project access invalidates the whole observation rather than preserving another successful reply.
  for(const result of results)if(result.status==='rejected'&&result.reason instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(result.reason.code))throw result.reason;
  return {receivedAt:new Date().toISOString(),sources:captured(results[0]),bible:captured(results[1]),development:captured(results[2]),outline:captured(results[3]),formal:captured(results[4]),production:captured(results[5]),quality:captured(results[6]),compliance:captured(results[7])};
}
function count(observation:ProjectGuideObservation,collection:string):number|null{const formal=observation.formal;if(formal.status!=='read')return null;const rows=formal.value.counts.filter(row=>row.collection===collection);return rows.length===1?rows[0]!.count:null;}
function quantity(value:number|null){return value===null?'未返回数量':value.toLocaleString('zh-CN');}
function unavailable(code:string){return ({NOT_FOUND:'入口或记录尚未接入',PROJECT_BINDING_MISSING:'当前项目尚未关联正式内容',PRINCIPAL_BINDING_MISSING:'当前阅读身份尚未关联正式内容',SNAPSHOT_STALE:'正式内容已变化，请重新读取',STORAGE_FAILED:'存储暂不可用',SOURCE_POLICY_MISSING:'此功能尚未配置',READ_FAILED:'本次读取未确认'} as Record<string,string>)[code]??`本次读取未确认（${code}）`;}
function observation<T>(slot:GuideRead<T>|undefined,describe:(value:T)=>string):Pick<ProjectGuideStep,'observation'|'state'>{return !slot?{observation:'尚未读取项目记录',state:'not_read'}:slot.status==='unavailable'?{observation:unavailable(slot.code),state:'unavailable'}:{observation:describe(slot.value),state:'observed'};}
function page(count:number,nextCursor:string|null){return `本页读取 ${count.toLocaleString('zh-CN')} 条${nextCursor===null?'，目录没有后续页':'，仍有后续页未读取'}`;}
/** Directory marks and counts guide navigation; none are promoted to current approvals or complete scripts. */
export function projectGuideSteps(route:ProjectGuideRoute,read:ProjectGuideObservation|null):readonly ProjectGuideStep[]{
  const steps:Omit<ProjectGuideStep,'number'>[]=[];
  if(route==='adaptation'){
    steps.push({id:'source',title:'整理原始材料',description:'导入小说或剧本，明确阅读范围和来源问题。',destination:'sources',action:'进入来源与阅读',...observation(read?.sources,value=>`${page(value.items.length,value.nextCursor)}。来源目录不代表正文已阅读或预检已完成。`)});
    steps.push({id:'bible',title:'形成故事材料',description:'抽取人物、关系和事实，核对引文并保存人工确认。',destination:'bible',action:'进入知识提取与审阅',...observation(read?.bible,value=>`${page(value.items.length,value.nextCursor)}；其中 ${value.items.filter(row=>row.reviewStatus==='confirmed'&&!row.sourceChanged).length} 条标记已确认且未报告来源变化。继续前仍需打开原记录。`)});
  }else if(route==='original'){
    steps.push({id:'development',title:'从一句话开始',description:'保存创意简报，依次形成设定和分集，并明确审阅两阶段。',destination:'development',action:'进入原创开发',...observation(read?.development,value=>`${page(value.items.length,value.nextCursor)}；其中 ${value.items.filter(row=>row.foundationReviewStatus==='reviewed'&&row.episodesReviewStatus==='reviewed'&&!row.sourceChanged).length} 条两阶段均标记已审且未报告来源变化。此处没有读取完整人审。`)});
  }
  if(route!=='adopted')steps.push({id:'outline',title:'确定一季的骨架',description:'从已审材料形成五件套和分集地图，审阅后明确采用正式大纲。',destination:'outline',action:'进入剧作大纲',...observation(read?.outline,value=>`${page(value.items.length,value.nextCursor)}；其中 ${value.items.filter(row=>row.reviewStatus==='reviewed').length} 条标记已审。目录没有来源当前性或正式采用证明。`)});
  else steps.push({id:'formal-outline',title:'确认正式起点',description:'打开已有正式大纲，核对分集规划和版本；候选保存与正式采用分别处理。',destination:'outline',action:'打开大纲与正式采用',...observation(read?.formal,()=>`正式快照：${quantity(count(read!,'adaptation_plans'))} 份改编规划，${quantity(count(read!,'episodes'))} 集。数量不证明已审来源和大纲完整性。`)});
  steps.push({id:'production',title:'逐集推进制作',description:'选择已采用大纲，明确创建多集制片批次；逐集处理生成、人审、采用与四账交接。',destination:'crew',action:'进入剧组与多集进度',...observation(read?.production,value=>value.canRead?'多集进度阅读入口已接入；本次尚未读取批次、任务或费用。':'多集进度阅读入口尚未接入；剧组中的已有任务仍从原入口读取。')});
  steps.push({id:'screenplay',title:'定稿并衔接四本账',description:'核对正式剧本、四类声音和已采用前账，明确人审、定稿及集末交接。',destination:'formal-script',action:'进入正式剧本与四账',...observation(read?.formal,()=>`本次正式快照有 ${quantity(count(read!,'scenes'))} 场、${quantity(count(read!,'lines'))} 句台词、${quantity(count(read!,'continuity_snapshots'))} 份四账记录。未读取全文、锁或交接证明，不判整集完成。`)});
  const editorial=observation(read?.quality,value=>value.canStart?'质量入口允许明确创建新运行':'质量入口当前不能创建新运行');
  const compliance=observation(read?.compliance,value=>value.canStart?'合规入口允许明确创建预审':'合规入口当前不能创建新预审');
  steps.push({id:'editorial',title:'审稿与预审',description:'从原候选或已审稿启动质量三轮和合规预审，逐项处理发现及人工理由。',destination:'editorial',action:'进入合规与质量审阅',state:editorial.state==='not_read'&&compliance.state==='not_read'?'not_read':editorial.state==='unavailable'||compliance.state==='unavailable'?'unavailable':'observed',observation:`质量：${editorial.observation}；合规：${compliance.observation}。入口可用不代表审阅、媒体质量或法务签核完成。`});
  return steps.map((step,index)=>({...step,number:String(index+1).padStart(2,'0')}));
}
export function projectGuideSuggestion(route:ProjectGuideRoute,read:ProjectGuideObservation|null):{destination:ProjectGuideDestination;reason:string}{
  if(route==='adaptation'){
    if(!read||read.sources.status!=='read'||read.sources.value.items.length===0)return {destination:'sources',reason:'先打开来源页，选择本次要使用的原始材料。'};
    if(read.bible.status!=='read'||!read.bible.value.items.some(row=>row.reviewStatus==='confirmed'&&!row.sourceChanged))return {destination:'bible',reason:'本次目录页还没有可用的已确认故事材料，请到知识提取页选择或继续原记录。'};
  }
  if(route==='original'&&(!read||read.development.status!=='read'||!read.development.value.items.some(row=>row.foundationReviewStatus==='reviewed'&&row.episodesReviewStatus==='reviewed'&&!row.sourceChanged)))return {destination:'development',reason:'先打开原创开发，选择创意简报或继续两阶段审阅。'};
  const plans=read?count(read,'adaptation_plans'):null,episodes=read?count(read,'episodes'):null;
  if(plans===null||plans===0||episodes===null||episodes===0)return {destination:'outline',reason:'本次尚未读到同时含改编规划和分集的正式快照，请先在大纲页核对正式起点。'};
  return {destination:'crew',reason:'正式快照已有改编规划与分集。可到剧组核对实际批次及待办，是否可继续仍按原来源条件判定。'};
}
