import {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {LineCommentMessagesPageSchema,type LineCommentMessagesPage} from '@camery/ir/line-comments-http';
import {WorkbenchAgentCommentContextSchema,hasWorkbenchAgentMention,type WorkbenchAgentCommentContext} from '@camery/ir/workbench-agent-comment';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {WorkbenchAgentLocalScopeSchema,type WorkbenchAgentLocalScope} from './task-scope.js';

const Offer=z.strictObject({scope:WorkbenchAgentLocalScopeSchema,context:WorkbenchAgentCommentContextSchema});
export type WorkbenchAgentCommentOfferValue=z.infer<typeof Offer>;
export type WorkbenchAgentCommentOffer=WorkbenchAgentCommentOfferValue&{sequence:number};
export function captureWorkbenchAgentCommentOffer(input:unknown):WorkbenchAgentCommentOfferValue{const value=Offer.parse(snapshotJson(input,65536,65536));if(!hasWorkbenchAgentMention(value.context.comment.body))throw new Error('WORKBENCH_AGENT_MENTION_REQUIRED');freezeScreenplayPreparation(value);return value;}
/** Select one actually read page member; pagination never implies the rest of the thread has been read. */
export function createWorkbenchAgentCommentOffer(scope:WorkbenchAgentLocalScope,thread:WorkbenchAgentCommentContext['thread'],input:LineCommentMessagesPage,commentId:string){
  const page=LineCommentMessagesPageSchema.parse(snapshotJson(input,983040,65536));
  if(page.projectKey!==scope.projectId||page.threadId!==thread.threadId||page.threadRevision!==thread.revision||page.section!=='comments'||page.comments.filter(row=>row.commentId===commentId).length!==1)throw new Error('WORKBENCH_AGENT_COMMENT_MEMBER');
  return captureWorkbenchAgentCommentOffer({scope,context:{kind:'line_comment_copy',trust:'untrusted_context_copy',thread,comment:page.comments.find(row=>row.commentId===commentId)}});
}
function splitPair(text:string,index:number){return index>0&&index<text.length&&text.charCodeAt(index-1)>=0xd800&&text.charCodeAt(index-1)<=0xdbff&&text.charCodeAt(index)>=0xdc00&&text.charCodeAt(index)<=0xdfff;}
/** Exact old line/beat/scene pins must still be present. No historical quote is automatically moved to a replacement line. */
export function commentMatchesWorkbenchSource(context:WorkbenchAgentCommentContext,p:StoryboardWorkbench,shots:readonly {id:string;version:number}[]){
  const t=context.thread,a=t.anchor,s=p.rhythm.source,line=p.lines.find(row=>row.id===a.lineId&&row.version===a.lineVersion),beat=p.beats.find(row=>row.id===a.beatId);
  return hasWorkbenchAgentMention(context.comment.body)&&t.sourceState==='current'&&t.currentLineVersion===a.lineVersion&&a.projectId===s.projectId&&a.packageId===s.packageId&&a.episodeId===s.episode.id&&a.snapshotRevision<=s.snapshotRevision&&a.writeVersion<=s.writeVersion&&!!line&&!!beat&&beat.scene_id===a.sceneId&&line.beat_id===a.beatId&&line.speaker_id===a.speakerId&&line.kind===a.kind&&a.end<=line.text.length&&!splitPair(line.text,a.start)&&!splitPair(line.text,a.end)&&line.text.slice(a.start,a.end)===a.quote&&(!line.only_rendition_ids||line.only_rendition_ids.includes(s.rendition.id))&&shots.length>0&&shots.length<=8&&shots.every(pin=>s.shots.some(shot=>shot.id===pin.id&&shot.version===pin.version&&shot.scene_id===a.sceneId&&shot.beat_refs.includes(a.beatId)));
}
