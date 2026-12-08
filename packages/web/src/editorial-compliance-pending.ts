import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {EditorialComplianceCommandSchema,EDITORIAL_COMPLIANCE_COMMAND_BYTES,type EditorialComplianceCommand} from '@camery/ir/editorial-compliance';
import {IntakeIdSchema} from '@camery/ir/trend-intake';

export type EditorialCompliancePending=EditorialComplianceCommand;

/** Explicit recovery download; the original order, reasons and body remain intact and carry no credential. */
export function exportEditorialCompliancePending(projectId:string,entry:EditorialCompliancePending):void{
  let copied:unknown;try{copied=snapshotJson(entry,EDITORIAL_COMPLIANCE_COMMAND_BYTES,65536);}catch(problem){throw new Error(`Editorial compliance export failed (${problem instanceof JsonBoundaryError?problem.code:'INVALID_INPUT'})`);}
  const project=IntakeIdSchema.safeParse(projectId),command=EditorialComplianceCommandSchema.safeParse(copied);
  if(!project.success||!command.success)throw new Error('Editorial compliance export failed (INVALID_INPUT)');
  const blob=new Blob([JSON.stringify({schema:'camery.editorial-compliance-pending/local-v1',projectId:project.data,command:command.data},null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  try{const link=document.createElement('a');link.href=url;link.download=`editorial-compliance-${command.data.runId}-${command.data.target.kind}.json`;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
