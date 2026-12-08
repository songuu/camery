import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {SharedCandidateDetailSchema,SharedCandidateSourceSchema,type SharedCandidateDetail} from '@camery/ir/shared-candidates';
import {ApiError} from './api.js';

const Selection=z.strictObject({tenantId:IntakeIdSchema,userId:IntakeIdSchema,projectKey:IntakeIdSchema,
  projectId:SharedCandidateDetailSchema.shape.projectId,snapshotRevision:SharedCandidateDetailSchema.shape.snapshotRevision,writeVersion:SharedCandidateDetailSchema.shape.writeVersion,
  candidateId:SharedCandidateDetailSchema.shape.candidateId,baseRevision:SharedCandidateDetailSchema.shape.baseRevision,
  source:SharedCandidateSourceSchema.refine(value=>value.kind!=='unmanaged'&&(value.state==='current'||value.state==='stale')),
});
export type TrendCandidateHandoff=z.infer<typeof Selection>;
export interface TrendCandidateNavigation{selection:Readonly<TrendCandidateHandoff>;sequence:number}
export function captureTrendCandidateHandoff(input:unknown):Readonly<TrendCandidateHandoff>{
  let copied:unknown;try{copied=snapshotJson(input,32768);}catch{throw new ApiError('INVALID_REQUEST');}
  const parsed=Selection.safeParse(copied);if(!parsed.success)throw new ApiError('INVALID_REQUEST');
  Object.freeze(parsed.data.source);return Object.freeze(parsed.data);
}
/** Only metadata from an actual detail response is carried. It confers neither preview contents nor adoption authority. */
export function createTrendCandidateHandoff(owner:{tenantId:string;userId:string;projectKey:string},detail:SharedCandidateDetail):Readonly<TrendCandidateHandoff>|null{
  let copied:unknown;try{copied=snapshotJson(detail,983040,131072);}catch{return null;}
  const parsed=SharedCandidateDetailSchema.safeParse(copied);if(!parsed.success)return null;
  const value=parsed.data;
  if(value.projectKey!==owner.projectKey||!value.managed||value.status!=='candidate'||value.source.kind==='unmanaged'||!['current','stale'].includes(value.source.state))return null;
  try{return captureTrendCandidateHandoff({...owner,projectId:value.projectId,snapshotRevision:value.snapshotRevision,writeVersion:value.writeVersion,candidateId:value.candidateId,baseRevision:value.baseRevision,source:value.source});}catch{return null;}
}
export function trendCandidateHeadMatches(value:TrendCandidateHandoff,head:{projectId:string;snapshotRevision:number;writeVersion:number}):boolean{
  return head.projectId===value.projectId&&head.snapshotRevision===value.snapshotRevision&&head.writeVersion===value.writeVersion;
}
export function trendCandidateDetailMatches(value:TrendCandidateHandoff,detail:SharedCandidateDetail):boolean{
  const actual=createTrendCandidateHandoff({tenantId:value.tenantId,userId:value.userId,projectKey:value.projectKey},detail);
  return actual!==null&&actual.projectId===value.projectId&&actual.snapshotRevision===value.snapshotRevision&&actual.writeVersion===value.writeVersion&&actual.candidateId===value.candidateId&&actual.baseRevision===value.baseRevision
    &&actual.source.kind===value.source.kind&&actual.source.sourceKey===value.source.sourceKey&&actual.source.runId===value.source.runId&&actual.source.state===value.source.state;
}
