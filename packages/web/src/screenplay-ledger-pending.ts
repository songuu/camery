import {snapshotJson} from '@camery/methods/json';
import {ScreenplayLedgerPrepareCommandSchema,type ScreenplayLedgerPrepareCommand} from '@camery/ir/screenplay-ledger';
export type ScreenplayLedgerPending=ScreenplayLedgerPrepareCommand;
export function exportScreenplayLedgerPending(projectId:string,entry:ScreenplayLedgerPending):void{const command=ScreenplayLedgerPrepareCommandSchema.parse(snapshotJson(entry,32768)),blob=new Blob([JSON.stringify({schema:'camery.screenplay-ledger-pending/local-v1',projectId,command})],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`screenplay-ledger-${command.candidateId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
