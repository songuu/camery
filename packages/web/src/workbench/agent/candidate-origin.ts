import type {SharedCandidateSummary,SharedCandidateSourceKind} from '@camery/ir/shared-candidates';

type Candidate=Pick<SharedCandidateSummary,'source'|'authorKind'|'workbenchAgent'|'compensation'>;
const names:Record<SharedCandidateSourceKind,string>={manual:'编辑候选',development:'故事开发',outline:'改编大纲',screenplay:'剧本候选',unmanaged:'未托管原生候选'};
/** Storage routing is not authorship. Legacy manual headers do not prove that a human wrote the proposal. */
export function candidateSourceName(value:Candidate){if(value.compensation)return '条件补偿候选';if(value.authorKind==='agent_run')return value.workbenchAgent?'工作台 Agent 提议':'Agent 提议';if(value.source.kind!=='manual')return names[value.source.kind];return value.authorKind==='system'?'系统提议':value.authorKind==='user'?'人工候选':'编辑候选';}
