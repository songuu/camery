import type { WorkbenchTab } from './messages.js';

export type NavStageId = 'overview' | 'development' | 'script' | 'production' | 'visual' | 'radar';

export type NavIconId =
  | 'compass'
  | 'book'
  | 'extract'
  | 'spark'
  | 'outline'
  | 'aperture'
  | 'scroll'
  | 'dialogue'
  | 'compare'
  | 'shield'
  | 'crew'
  | 'anchor'
  | 'clapper'
  | 'radar'
  | 'review';

export type NavRequirement = 'none' | 'connected' | 'project';

export interface NavItemConfig {
  readonly id: WorkbenchTab;
  readonly stage: NavStageId;
  readonly label: string;
  readonly shortHint: string;
  readonly icon: NavIconId;
  readonly requires: NavRequirement;
  readonly keywords: readonly string[];
}

export interface NavStageConfig {
  readonly id: NavStageId;
  readonly numeral: string;
  readonly label: string;
  readonly items: readonly NavItemConfig[];
}

export type AnchorSubTab = 'native' | 'appearance' | 'local';
export type DirectorSubTab = 'storyboard' | 'staging' | 'generation';
export type CrewSubTab = 'issues' | 'production' | 'budget';
export type EditorialSubTab = 'records' | 'launch' | 'relay';
export type TrendsSubTab = 'live' | 'local';
export type TrendReviewSubTab = 'workflow' | 'archive';

export interface SubTabOption<T extends string = string> {
  readonly id: T;
  readonly label: string;
  readonly description: string;
  readonly requiresConnection?: boolean;
}

export interface QuickJumpEntry {
  readonly key: string;
  readonly tab: WorkbenchTab;
  readonly subTab?: string;
  readonly stageLabel: string;
  readonly title: string;
  readonly subtitle: string;
  readonly requires: NavRequirement;
  readonly searchText: string;
}

export const NAV_STAGES: readonly NavStageConfig[] = [
  {
    id: 'overview',
    numeral: '00',
    label: '起点与总览',
    items: [
      {
        id: 'project-guide',
        stage: 'overview',
        label: '项目向导',
        shortHint: '路线选择、项目记录与初始化规划',
        icon: 'compass',
        requires: 'project',
        keywords: ['向导', '路线', '初始化', 'guide', 'start'],
      },
    ],
  },
  {
    id: 'development',
    numeral: '01',
    label: '立项与故事开发',
    items: [
      {
        id: 'sources',
        stage: 'development',
        label: '来源与阅读',
        shortHint: '小说与剧本导入、预检及断点续读',
        icon: 'book',
        requires: 'none',
        keywords: ['原文', '小说', '导入', '阅读', 'sources', 'import'],
      },
      {
        id: 'bible',
        stage: 'development',
        label: '知识提取与审阅',
        shortHint: '人物、关系、世界规则抽取与引文核对',
        icon: 'extract',
        requires: 'connected',
        keywords: ['圣经', '设定', '人物', '关系', 'bible', 'extract'],
      },
      {
        id: 'development',
        stage: 'development',
        label: '原创开发',
        shortHint: '一句话创意到世界观、人物与分集开发',
        icon: 'spark',
        requires: 'connected',
        keywords: ['创意', '原创', '设定', 'development', 'original'],
      },
      {
        id: 'outline',
        stage: 'development',
        label: '剧作大纲',
        shortHint: '改编五件套、分集地图、情绪曲线与正式采用',
        icon: 'outline',
        requires: 'connected',
        keywords: ['五件套', '大纲', '分集', '情绪', 'outline'],
      },
      {
        id: 'shootability',
        stage: 'development',
        label: '可拍性画像',
        shortHint: '场景人物复杂度、高风险动作与成本区间',
        icon: 'aperture',
        requires: 'project',
        keywords: ['成本', '预算', '评估', '可拍性', 'shootability'],
      },
    ],
  },
  {
    id: 'script',
    numeral: '02',
    label: '剧本与审校',
    items: [
      {
        id: 'formal-script',
        stage: 'script',
        label: '正式剧本与四账',
        shortHint: '节拍流剧本、四类声音语义与集末四本账',
        icon: 'scroll',
        requires: 'project',
        keywords: ['剧本', '四账', '台词本', '定稿', 'screenplay', 'continuity'],
      },
      {
        id: 'line-comments',
        stage: 'script',
        label: '台词讨论',
        shortHint: '围绕原台词的审校批注、线程与 Agent 协助',
        icon: 'dialogue',
        requires: 'project',
        keywords: ['台词', '评论', '批注', '讨论', 'comments'],
      },
      {
        id: 'versions',
        stage: 'script',
        label: '版本对比',
        shortHint: '多版本差异并排阅读、局部候选与人工采用',
        icon: 'compare',
        requires: 'project',
        keywords: ['版本', '差异', '候选', '采用', 'diff', 'versions'],
      },
      {
        id: 'editorial',
        stage: 'script',
        label: '合规与质量审阅',
        shortHint: '质量三轮审稿、合规预审、豁免理由与流转',
        icon: 'shield',
        requires: 'project',
        keywords: ['合规', '质量', '审稿', '豁免', 'editorial', 'compliance'],
      },
    ],
  },
  {
    id: 'production',
    numeral: '03',
    label: '剧组与制片调度',
    items: [
      {
        id: 'crew',
        stage: 'production',
        label: '剧组与问题',
        shortHint: '待决问题收件箱、多集制片批次与真实预算账本',
        icon: 'crew',
        requires: 'project',
        keywords: ['剧组', '任务', '问题', '制片', '预算', 'crew', 'budget'],
      },
    ],
  },
  {
    id: 'visual',
    numeral: '04',
    label: '锚点与导演分镜',
    items: [
      {
        id: 'anchors',
        stage: 'visual',
        label: '锚点工作台',
        shortHint: '角色/场景/道具/声音锚点、AI 试镜与造型时间线',
        icon: 'anchor',
        requires: 'none',
        keywords: ['锚点', '试镜', '声音', '造型', '时间线', 'anchors', 'casting'],
      },
      {
        id: 'director',
        stage: 'visual',
        label: '导演分镜与出片',
        shortHint: '分镜三视图、站位机位图、镜头配方卡与帧生成',
        icon: 'clapper',
        requires: 'project',
        keywords: ['导演', '分镜', '镜头表', '时间线', '站位', '机位', '出片', '生成', 'storyboard', 'director'],
      },
    ],
  },
  {
    id: 'radar',
    numeral: '05',
    label: '热点雷达',
    items: [
      {
        id: 'trends',
        stage: 'radar',
        label: '趋势接入',
        shortHint: '采集器健康状态、热点日报与本地批次准备',
        icon: 'radar',
        requires: 'none',
        keywords: ['热点', '趋势', '日报', '采集', 'trends', 'intake'],
      },
      {
        id: 'trend-reviews',
        stage: 'radar',
        label: '趋势审阅',
        shortHint: '热点规则审阅、作答确认、报告归档与证据阅读',
        icon: 'review',
        requires: 'none',
        keywords: ['热点', '审阅', '归档', '反同质化', 'trend-reviews'],
      },
    ],
  },
];

export const ANCHOR_SUBTABS: readonly SubTabOption<AnchorSubTab>[] = [
  { id: 'native', label: '正式锚点与试镜', description: '原生锚点候选、AI 试镜与声音试音', requiresConnection: true },
  { id: 'appearance', label: '造型时间线', description: '造型识别、人工审阅与原生造型绑定', requiresConnection: true },
  { id: 'local', label: '本地锚点草案', description: '离线可编辑的根锚点引用图与影响预览' },
];

export const DIRECTOR_SUBTABS: readonly SubTabOption<DirectorSubTab>[] = [
  { id: 'storyboard', label: '分镜三视图', description: '分镜板 / 镜头表 / 时间线、节奏条与分镜修订' },
  { id: 'staging', label: '导演与机位', description: '导演阐述、站位与机位地图及镜头摄影参考' },
  { id: 'generation', label: '配方卡与出片', description: '镜头配方卡、模型可拍性评估与帧生成任务' },
];

export const CREW_SUBTABS: readonly SubTabOption<CrewSubTab>[] = [
  { id: 'issues', label: '待决问题', description: '剧组问题收件箱与本人趋势待决问题' },
  { id: 'production', label: '制片进度与启动', description: '原作到五件套及多集剧本制片批次' },
  { id: 'budget', label: '预算账本', description: '项目真实费用与预算闸门记录' },
];

export const EDITORIAL_SUBTABS: readonly SubTabOption<EditorialSubTab>[] = [
  { id: 'records', label: '审阅记录与依据', description: '已保存的质量与合规报告及原依据定位' },
  { id: 'launch', label: '发起审阅', description: '明确启动质量三轮审稿或合规预审' },
  { id: 'relay', label: '流转与复审任务', description: '质量发现接力及复审任务分派' },
];

export const TRENDS_SUBTABS: readonly SubTabOption<TrendsSubTab>[] = [
  { id: 'live', label: '日报与采集状态', description: '采集器接收健康度与已存热点日报', requiresConnection: true },
  { id: 'local', label: '本地批次与回执', description: '离线批次准备、CSV 模板与回执审阅' },
];

export const TREND_REVIEW_SUBTABS: readonly SubTabOption<TrendReviewSubTab>[] = [
  { id: 'workflow', label: '发起审阅与作答', description: '启动趋势规则审阅并确认待决问题', requiresConnection: true },
  { id: 'archive', label: '归档与证据阅读', description: '已归档报告与原字段 UTF-16 证据定位' },
];

const NAV_ITEMS_BY_ID: ReadonlyMap<WorkbenchTab, { stage: NavStageConfig; item: NavItemConfig }> = new Map(
  NAV_STAGES.flatMap((stage) => stage.items.map((item) => [item.id, { stage, item }] as const)),
);

export function findNavMeta(tab: WorkbenchTab): { readonly stage: NavStageConfig; readonly item: NavItemConfig } {
  return NAV_ITEMS_BY_ID.get(tab) ?? { stage: NAV_STAGES[1]!, item: NAV_STAGES[1]!.items[0]! };
}

export function isNavDisabled(requires: NavRequirement, connected: boolean, hasProject: boolean): boolean {
  if (requires === 'none') return false;
  if (requires === 'connected') return !connected;
  return !connected || !hasProject;
}

export function buildQuickJumpEntries(): readonly QuickJumpEntry[] {
  const entries: QuickJumpEntry[] = [];
  for (const stage of NAV_STAGES) {
    for (const item of stage.items) {
      entries.push({
        key: item.id,
        tab: item.id,
        stageLabel: `${stage.numeral} ${stage.label}`,
        title: item.label,
        subtitle: item.shortHint,
        requires: item.requires,
        searchText: `${stage.label} ${item.label} ${item.shortHint} ${item.keywords.join(' ')}`.toLowerCase(),
      });
    }
  }
  const subGroups: ReadonlyArray<{
    readonly tab: WorkbenchTab;
    readonly items: readonly SubTabOption[];
  }> = [
    { tab: 'anchors', items: ANCHOR_SUBTABS },
    { tab: 'director', items: DIRECTOR_SUBTABS },
    { tab: 'crew', items: CREW_SUBTABS },
    { tab: 'editorial', items: EDITORIAL_SUBTABS },
    { tab: 'trends', items: TRENDS_SUBTABS },
    { tab: 'trend-reviews', items: TREND_REVIEW_SUBTABS },
  ];
  for (const group of subGroups) {
    const meta = findNavMeta(group.tab);
    for (const sub of group.items) {
      const requires: NavRequirement = sub.requiresConnection && meta.item.requires === 'none' ? 'project' : meta.item.requires;
      entries.push({
        key: `${group.tab}:${sub.id}`,
        tab: group.tab,
        subTab: sub.id,
        stageLabel: meta.item.label,
        title: sub.label,
        subtitle: sub.description,
        requires,
        searchText: `${meta.stage.label} ${meta.item.label} ${sub.label} ${sub.description}`.toLowerCase(),
      });
    }
  }
  return entries;
}

export function filterQuickJumpEntries(
  entries: readonly QuickJumpEntry[],
  query: string,
  connected: boolean,
  hasProject: boolean,
): readonly QuickJumpEntry[] {
  const trimmed = query.trim().toLowerCase();
  const terms = trimmed ? trimmed.split(/\s+/) : [];
  return entries
    .filter((entry) => terms.every((term) => entry.searchText.includes(term)))
    .toSorted((left, right) => {
      const leftDisabled = isNavDisabled(left.requires, connected, hasProject) ? 1 : 0;
      const rightDisabled = isNavDisabled(right.requires, connected, hasProject) ? 1 : 0;
      if (leftDisabled !== rightDisabled) return leftDisabled - rightDisabled;
      const leftIsSub = left.subTab ? 1 : 0;
      const rightIsSub = right.subTab ? 1 : 0;
      return leftIsSub - rightIsSub;
    });
}
