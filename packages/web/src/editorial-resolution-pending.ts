import {EditorialResolveCommandSchema,type EditorialResolveCommand} from '@camery/ir/editorial-resolution';
import {IntakeIdSchema} from '@camery/ir/trend-intake';

export type EditorialResolutionPending=EditorialResolveCommand;

/** Export only on an explicit user action; never include a credential or infer the write outcome. */
export function exportEditorialResolutionPending(projectId:string,entry:EditorialResolutionPending):void{
  const project=IntakeIdSchema.safeParse(projectId),command=EditorialResolveCommandSchema.safeParse(entry);
  if(!project.success||!command.success)throw new Error('Editorial resolution export failed (INVALID_INPUT)');
  const blob=new Blob([JSON.stringify({schema:'camery.editorial-resolution-pending/local-v1',projectId:project.data,command:command.data},null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  try{const link=document.createElement('a');link.href=url;link.download=`editorial-resolution-${command.data.runId}-cycle-${command.data.cycle}.json`;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
