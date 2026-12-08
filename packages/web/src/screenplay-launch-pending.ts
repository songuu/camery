import {snapshotJson} from '@camery/methods/json';
import {ScreenplayLaunchCommandSchema,type ScreenplayLaunchCommand} from '@camery/ir/screenplay-launch';
export type ScreenplayLaunchPending=ScreenplayLaunchCommand;
export function exportScreenplayLaunchPending(projectId:string,entry:ScreenplayLaunchPending):void{const command=ScreenplayLaunchCommandSchema.parse(snapshotJson(entry,32768)),blob=new Blob([JSON.stringify({schema:'camery.screenplay-launch-pending/local-v1',projectId,command})],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`screenplay-launch-${command.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
