import type {CrewTaskStatus} from '@camery/ir/crew';

export const crewTaskStatusLabels:Record<CrewTaskStatus,string>={queued:'排队中',running:'进行中',waiting:'等待输入',succeeded:'已完成',failed:'需处理',cancelled:'已取消'};
export const crewAgentName=(name:string)=>({producer:'制片',researcher:'资料研究',developer:'开发',writer:'编剧',reviewer:'审片',continuity:'场记',production:'制作','quality-blackboard':'质量审阅'} as Record<string,string>)[name]??name;
