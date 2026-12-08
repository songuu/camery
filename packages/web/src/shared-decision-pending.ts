import {SharedCandidateDecisionSchema,type SharedCandidateDecision} from '@camery/ir/shared-candidate-decisions';
import {IntakeIdSchema} from '@camery/ir/trend-intake';

export type SharedDecisionPending=SharedCandidateDecision;

/** Explicit local download of the original decision only. No credential or inferred success belongs in this file. */
export function exportSharedDecisionPending(projectId:string,entry:SharedDecisionPending):void{
  const project=IntakeIdSchema.safeParse(projectId),parsed=SharedCandidateDecisionSchema.safeParse(entry);
  if(!project.success||!parsed.success)throw new Error('Shared decision export failed (INVALID_INPUT)');
  const url=URL.createObjectURL(new Blob([JSON.stringify({schema:'camery.shared-decision-pending/local-v1',projectId:project.data,decision:parsed.data},null,2)],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`shared-decision-${parsed.data.requestId}.json`;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
