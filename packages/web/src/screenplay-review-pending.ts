import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {ScreenplayReviewCommandSchema,SCREENPLAY_REVIEW_COMMAND_BYTES,type ScreenplayReviewCommand} from '@camery/ir/screenplay-review';
import {IntakeIdSchema} from '@camery/ir/trend-intake';

export type ScreenplayReviewPending=ScreenplayReviewCommand;

/** Preserve the complete native decision and its original waiver order, without a credential or inferred outcome. */
export function exportScreenplayReviewPending(projectId:string,entry:ScreenplayReviewPending):void{
  let copied:unknown;try{copied=snapshotJson(entry,SCREENPLAY_REVIEW_COMMAND_BYTES,65536);}catch(problem){throw new Error(`Screenplay review export failed (${problem instanceof JsonBoundaryError?problem.code:'INVALID_INPUT'})`);}
  const project=IntakeIdSchema.safeParse(projectId),command=ScreenplayReviewCommandSchema.safeParse(copied);
  if(!project.success||!command.success)throw new Error('Screenplay review export failed (INVALID_INPUT)');
  const blob=new Blob([JSON.stringify({schema:'camery.screenplay-review-pending/local-v1',projectId:project.data,command:command.data},null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);
  try{const link=document.createElement('a');link.href=url;link.download=`screenplay-review-${command.data.candidateId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
