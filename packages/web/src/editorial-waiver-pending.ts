import {EditorialWaiveCommandSchema,type EditorialWaiveCommand} from '@camery/ir/editorial-waiver';
import {IntakeIdSchema} from '@camery/ir/trend-intake';

export type EditorialWaiverPending=EditorialWaiveCommand;

/** Preserve only the original business command. The host's credential never belongs in a recovery file. */
export function exportEditorialWaiverPending(projectId:string,entry:EditorialWaiverPending):void{
  const project=IntakeIdSchema.safeParse(projectId),command=EditorialWaiveCommandSchema.safeParse(entry);
  if(!project.success||!command.success)throw new Error('Editorial reason export failed (INVALID_INPUT)');
  const blob=new Blob([JSON.stringify({schema:'camery.editorial-waiver-pending/local-v1',projectId:project.data,command:command.data},null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  try{const link=document.createElement('a');link.href=url;link.download=`editorial-reason-${command.data.runId}-${command.data.finding.id}.json`;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
