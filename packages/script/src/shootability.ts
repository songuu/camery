import type {StoryboardPackage} from '@camery/ir';
import {ShootabilityAssumptionsSchema,ShootabilityScopeSchema} from '@camery/ir/shootability';
import type {ShootabilityAssumptions,ShootabilityCategory,ShootabilityCostKind,ShootabilityIssue,ShootabilityReport,ShootabilityScope} from '@camery/ir/shootability';

export class ShootabilityError extends Error{
  override readonly name='ShootabilityError';
  constructor(readonly code:'INVALID_INPUT'|'NOT_FOUND'|'INPUT_LIMIT'){super(`Shootability operation failed (${code})`);}
}
interface Rule{kind:ShootabilityCategory;pattern:RegExp;problem:string;audienceImpact:string;suggestion:string;severity:'minor'|'major'}
const rules:readonly Rule[]=[
  {kind:'night',pattern:/夜景|夜间|深夜|凌晨|夜幕/u,severity:'minor',problem:'文本包含夜景制作线索。',audienceImpact:'人物和关键动作需要在暗部保持可辨识。',suggestion:'提前统一夜景光线参考，并考虑相邻夜景复用场地与造型。'},
  {kind:'water',pattern:/水下|潜水|溺水|洪水|落水|海浪/u,severity:'major',problem:'文本包含复杂水体或水下动作线索。',audienceImpact:'水体运动与人物状态不连续会影响观众理解动作。',suggestion:'明确哪些水体效果需要呈现，把关键动作拆成可独立表达的段落。'},
  {kind:'fire',pattern:/火灾|爆炸|燃烧|火海|爆破/u,severity:'major',problem:'文本包含火焰或爆炸效果线索。',audienceImpact:'效果强度与人物反应需要保持因果和空间关系。',suggestion:'先明确必要效果的范围，评估用反应镜头与局部画面表达的方案。'},
  {kind:'stunt',pattern:/追车|翻车|坠落|跳楼|打斗|搏斗|飞跃/u,severity:'major',problem:'文本包含高速或复杂肢体动作线索。',audienceImpact:'动作方向或接触关系不清会削弱戏剧目标。',suggestion:'先写清起点、动作和结果，减少单个连续动作中的主体数量。'},
  {kind:'crowd',pattern:/人群|群众|上百|数百|千人|万人|大军/u,severity:'major',problem:'文本包含群体或大量主体线索。',audienceImpact:'主体拥挤可能遮蔽关键人物与叙事信息。',suggestion:'标明群体必须承担的叙事作用，考虑用局部、声音或重复背景表达规模。'},
  {kind:'animal',pattern:/马群|骑马|猛兽|兽群|动物群|飞鸟群/u,severity:'major',problem:'文本包含动物与群体运动线索。',audienceImpact:'动物的外观、数量和运动方向需要持续一致。',suggestion:'明确动物是否必须与人物同画面，预留统一参考和动作拆分。'},
  {kind:'child',pattern:/儿童|婴儿|幼儿|小学生/u,severity:'minor',problem:'文本包含幼龄角色的制作线索。',audienceImpact:'外观、声音与动作表现需要符合角色设定。',suggestion:'提前确定角色表现方式、声音设定与镜头范围。'},
  {kind:'effects',pattern:/瞬移|变身|隐身|飞行|传送门|巨龙|魔法/u,severity:'major',problem:'文本包含特殊形态或视觉效果线索。',audienceImpact:'变换前后的人物身份与空间关系需要让观众看清。',suggestion:'列出效果前、效果中和效果后的必要状态，优先确定能复用的视觉参考。'},
];
export const SHOOTABILITY_COST_KINDS:readonly ShootabilityCostKind[]=['scene','character','location','appearance','risk'];
export const emptyShootabilityAssumptions=():ShootabilityAssumptions=>({currency:'CNY',note:'',plannedSceneCount:null,plannedRiskSceneCount:null,rates:SHOOTABILITY_COST_KINDS.map(kind=>({kind,included:true,lowMinor:null,highMinor:null}))});
type Analysis=Omit<ShootabilityReport,'contractVersion'|'ruleVersion'|'source'|'issueCount'>&{issues:ShootabilityIssue[]};
/** Share the actual scoped membership with inventory readers so displayed rows and cost quantities cannot drift. */
export function selectShootabilityInventory(head:StoryboardPackage,suppliedScope:ShootabilityScope){
  const parsed=ShootabilityScopeSchema.safeParse(suppliedScope);if(!parsed.success)throw new ShootabilityError('INVALID_INPUT');const scope=parsed.data;
  if(scope.kind==='episode'&&!head.episodes.some(episode=>episode.id===scope.episodeId))throw new ShootabilityError('NOT_FOUND');
  const episodes=head.episodes.filter(episode=>scope.kind==='project'||episode.id===scope.episodeId);
  const scenes=head.scenes.filter(scene=>scope.kind==='project'||scene.episode_id===scope.episodeId),sceneIds=new Set(scenes.map(scene=>scene.id)),beatIds=new Set(head.beats.filter(beat=>sceneIds.has(beat.scene_id)).map(beat=>beat.id));
  const characterIds=new Set([...scenes.flatMap(scene=>scene.character_ids),...head.lines.filter(line=>beatIds.has(line.beat_id)).map(line=>line.speaker_id)]),locationIds=new Set(scenes.flatMap(scene=>scene.location_id?[scene.location_id]:[]));
  const usedAppearances=new Set(head.shots.filter(shot=>sceneIds.has(shot.scene_id)).flatMap(shot=>[...shot.start_state.characters,...shot.end_state.characters].map(character=>character.appearance_id)));
  const characters=head.characters.filter(character=>scope.kind==='project'||characterIds.has(character.id)),locations=head.locations.filter(location=>scope.kind==='project'||locationIds.has(location.id)),appearances=head.appearances.filter(appearance=>scope.kind==='project'||usedAppearances.has(appearance.id)||appearance.scene_ids.some(id=>sceneIds.has(id)));
  return {episodes,scenes,characters,locations,appearances,scenesWithoutLocation:scenes.filter(scene=>scene.location_id===null)};
}
function multiply(quantity:number,amount:number):number{const value=BigInt(quantity)*BigInt(amount);if(value>BigInt(Number.MAX_SAFE_INTEGER))throw new ShootabilityError('INPUT_LIMIT');return Number(value);}
function sum(values:number[]):number{const value=values.reduce((total,item)=>total+BigInt(item),0n);if(value>BigInt(Number.MAX_SAFE_INTEGER))throw new ShootabilityError('INPUT_LIMIT');return Number(value);}
/** Counts formal objects and reports lexical observations only; no model, mutation, approval or price lookup. */
export function analyzeShootability(head:StoryboardPackage,suppliedScope:ShootabilityScope,suppliedAssumptions:ShootabilityAssumptions=emptyShootabilityAssumptions()):Analysis{
  const parsedScope=ShootabilityScopeSchema.safeParse(suppliedScope),parsedAssumptions=ShootabilityAssumptionsSchema.safeParse(suppliedAssumptions);
  if(!parsedScope.success||!parsedAssumptions.success)throw new ShootabilityError('INVALID_INPUT');const scope=parsedScope.data,assumptions=parsedAssumptions.data;
  const {episodes,scenes,characters,locations,appearances,scenesWithoutLocation}=selectShootabilityInventory(head,scope);
  const plans='outline_episode_plans' in head?head.outline_episode_plans:[],hasOutline=plans.some(plan=>scope.kind==='project'||plan.episode_id===scope.episodeId),coverage=scenes.length?'scripted' as const:hasOutline?'outline_only' as const:'empty' as const;
  const issues:ShootabilityIssue[]=[],riskScenes=new Set<string>(),categoryScenes=new Map<ShootabilityCategory,Set<string>>(rules.map(rule=>[rule.kind,new Set()]));
  for(const scene of scenes)for(const rule of rules){
    for(const field of ['title','script_text'] as const){const match=rule.pattern.exec(scene[field]);if(!match)continue;
      categoryScenes.get(rule.kind)!.add(scene.id);riskScenes.add(scene.id);issues.push({id:`${scene.id}:${scene.version}:${rule.kind}:${field}:${match.index}`,category:rule.kind,severity:rule.severity,object:{collection:'scenes',id:scene.id,version:scene.version},path:field==='title'?'/title':'/script_text',start:match.index,end:match.index+match[0].length,quote:match[0],problem:rule.problem,audienceImpact:rule.audienceImpact,suggestion:rule.suggestion});break;
    }
  }
  issues.sort((left,right)=>left.id<right.id?-1:left.id>right.id?1:0);
  const inventory={episodes:episodes.length,scenes:scenes.length,characters:characters.length,locations:locations.length,appearances:appearances.length,scenesWithoutLocation:scenesWithoutLocation.length,highRiskScenes:riskScenes.size};
  const quantities:Record<ShootabilityCostKind,number|null>={scene:scenes.length||assumptions.plannedSceneCount,character:scenes.length?characters.length:characters.length||null,location:inventory.scenesWithoutLocation?null:scenes.length?locations.length:locations.length||null,appearance:scenes.length?appearances.length:appearances.length||null,risk:scenes.length?riskScenes.size:assumptions.plannedRiskSceneCount};
  const lines:ShootabilityReport['budget']['lines']=SHOOTABILITY_COST_KINDS.map(kind=>{
    const rate=assumptions.rates.find(item=>item.kind===kind)??{kind,included:true,lowMinor:null,highMinor:null},quantity=quantities[kind],unit=rate.lowMinor===null||rate.highMinor===null?null:{lowMinor:rate.lowMinor,highMinor:rate.highMinor};
    const basis=quantity===null?'unknown' as const:!scenes.length&&(kind==='scene'||kind==='risk')?'user_plan' as const:'formal_objects' as const;
    const subtotal=!rate.included||quantity===0?{lowMinor:0,highMinor:0}:quantity===null||unit===null?null:{lowMinor:multiply(quantity,unit.lowMinor),highMinor:multiply(quantity,unit.highMinor)};
    return {kind,included:rate.included,quantity,quantityBasis:basis,unit,subtotal};
  });
  const missing=lines.filter(line=>line.included&&line.subtotal===null).map(line=>line.kind);
  const total=missing.length||!lines.some(line=>line.included)?null:{lowMinor:sum(lines.map(line=>line.subtotal?.lowMinor??0)),highMinor:sum(lines.map(line=>line.subtotal?.highMinor??0))};
  return {scope,coverage,inventory,categories:rules.map(rule=>({kind:rule.kind,sceneCount:categoryScenes.get(rule.kind)!.size})),issues,assumptions,budget:{kind:'planning_estimate',status:total?'estimated':'incomplete',currency:assumptions.currency,lines,missing,total},limitations:[
    '这是基于已登记对象与人工单价的立项粗估，不是市场报价、已发生费用或精确成本结算。',
    '单价各项按可相加的独立工作范围填写，场景基础项不应重复包含另计的人物、场地、造型和复杂场景补充项。',
    '可以只估算明确计入的部分工作；没有计入任何费用项时不生成合计，未计入不代表该资源没有成本。',
    '复杂度来自文字线索，隐喻、否定或回忆也可能命中；未命中不代表制作没有难点。',
    '人物、场地与造型计数只反映当前范围的正式对象；未登记资源和未列工作不自动计入。',
    '已有正式场景时使用正式数量；人工计划数量只用于正式场景尚未形成的范围。未单列的道具、声音、工时等是否计入，应在计价范围中说明。',
    ...(inventory.scenesWithoutLocation?['存在未关联场地的场景，场地数量尚不完整。']:[]),
    ...(!scenes.length?['正式场景尚未形成；计划场景及复杂场景数量是人工假设，不能视为已经写出的剧本。']:[]),
  ]};
}
