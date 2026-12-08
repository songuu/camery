import type {ContinuityDraft,ContinuityLedger} from '@camery/ir';

export interface ContinuityIssueAddress{code:string;path:string;eventId:string|null}
export type ContinuityIssueTarget={kind:'draft_event';index:number}|{kind:'ledger_thread';index:number};
export type ContinuityIssueFocus=ContinuityIssueTarget&{sequence:number;sourceDigest:string;id:string;code:string;path:string};
/** These are the reducer's actual path grammars, never executable pointers or a search by a reused event ID. */
export function continuityIssueTarget(issue:ContinuityIssueAddress):ContinuityIssueTarget|null{
  if(!issue.eventId)return null;const event=/^events\.(0|[1-9][0-9]*)$/.exec(issue.path),thread=issue.code==='OVERDUE_THREAD'?/^ledger\.threads\.(0|[1-9][0-9]*)$/.exec(issue.path):null,match=event??thread;if(!match)return null;
  const index=Number(match[1]);if(!Number.isSafeInteger(index)||index<0||index>=2048)return null;return {kind:event?'draft_event':'ledger_thread',index};
}
export function resolveContinuityIssueFocus(issue:ContinuityIssueAddress,value:{draft?:ContinuityDraft;ledger?:ContinuityLedger},sourceDigest:string,sequence:number):ContinuityIssueFocus|null{
  const target=continuityIssueTarget(issue);if(!target)return null;
  if(target.kind==='draft_event'){const event=value.draft?.events[target.index];return event&&event.id===issue.eventId?{...target,sequence,sourceDigest,id:event.id,code:issue.code,path:issue.path}:null;}
  const thread=value.ledger?.threads[target.index];return thread&&thread.planted.eventId===issue.eventId?{...target,sequence,sourceDigest,id:thread.id,code:issue.code,path:issue.path}:null;
}
