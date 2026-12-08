import {SharedCandidateSelectionAddressSchema,type SharedCandidateSelectionAddress} from '@camery/ir/shared-candidate-http';
import {IntakeIdSchema} from '@camery/ir/trend-intake';

export type SharedSelectionPending=SharedCandidateSelectionAddress;

/** Manual local export only: retain the exact original IDs and operation list, without a session credential. */
export function exportSharedSelectionPending(projectId:string,entry:SharedSelectionPending):void{
  const project=IntakeIdSchema.safeParse(projectId),parsed=SharedCandidateSelectionAddressSchema.safeParse(entry);
  if(!project.success||!parsed.success)throw new Error('Shared selection export failed (INVALID_INPUT)');
  const bytes=JSON.stringify({schema:'camery.shared-selection-pending/local-v1',projectId:project.data,selection:parsed.data},null,2);
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/json;charset=utf-8'}));
  try{const link=document.createElement('a');link.href=url;link.download=`shared-selection-${parsed.data.command.applicationId}.json`;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
