import type {StoryboardPackage} from '@camery/ir';
import {CreateLineCommentSchema,LineCommentAnchorSchema,LineCommentThreadSchema,type CreateLineComment,type LineCommentAnchor,type LineCommentThread} from '@camery/ir/line-comments';
import {LineCommentSourceQuerySchema,type LineCommentSourceQuery} from '@camery/ir/line-comments-http';

export class LineCommentSourceError extends Error{
  override readonly name='LineCommentSourceError';
  constructor(readonly code:'SOURCE_CHANGED'|'NOT_FOUND'|'INVALID_INPUT'|'STORAGE_FAILED',readonly operation:string){super(`Line comments ${operation} failed (${code})`);}
}
export interface LineCommentThreadProjection{
  thread:LineCommentThread;sourceState:'current'|'changed'|'deleted';currentLineVersion:number|null;
  currentSnapshotRevision:number;currentWriteVersion:number;
}

function requireHeadRevision(head:StoryboardPackage,writeVersion:number):void{
  if(!Number.isSafeInteger(writeVersion)||writeVersion<1||!Number.isSafeInteger(head.revision.number)||head.revision.number<1)throw new LineCommentSourceError('STORAGE_FAILED','head revision');
}
function findUnique<T extends {id:string}>(values:readonly T[],id:string):T|undefined{
  const matches=values.filter(value=>value.id===id);
  if(matches.length>1)throw new LineCommentSourceError('STORAGE_FAILED','native object identity');
  return matches[0];
}
function splitSurrogate(text:string,index:number):boolean{
  if(index<=0||index>=text.length)return false;
  const before=text.charCodeAt(index-1),after=text.charCodeAt(index);
  return before>=0xD800&&before<=0xDBFF&&after>=0xDC00&&after<=0xDFFF;
}
function selectedTextMatches(text:string,selection:{start:number;end:number;quote:string}):boolean{
  return selection.start>=0&&selection.start<selection.end&&selection.end<=text.length&&!splitSurrogate(text,selection.start)&&!splitSurrogate(text,selection.end)&&text.slice(selection.start,selection.end)===selection.quote;
}

/** Read exactly the observed line and ancestry; no range, comment body or write intent is inferred. */
export function readLineCommentSource(head:StoryboardPackage,writeVersion:number,input:LineCommentSourceQuery){
  requireHeadRevision(head,writeVersion);const parsed=LineCommentSourceQuerySchema.safeParse(input);if(!parsed.success)throw new LineCommentSourceError('INVALID_INPUT','source query');const query=parsed.data;
  if(head.project.id!==query.nativeProjectId||head.package_id!==query.packageId||head.revision.number!==query.expectedSnapshotRevision||writeVersion!==query.expectedWriteVersion)throw new LineCommentSourceError('SOURCE_CHANGED','source baseline');
  const line=findUnique(head.lines,query.lineId);if(!line)throw new LineCommentSourceError('NOT_FOUND','source line');
  const beat=findUnique(head.beats,line.beat_id),scene=beat?findUnique(head.scenes,beat.scene_id):undefined,episode=scene?findUnique(head.episodes,scene.episode_id):undefined,speaker=findUnique(head.characters,line.speaker_id);
  if(!beat||!scene||!episode||!speaker)throw new LineCommentSourceError('STORAGE_FAILED','native line ancestry');
  if(line.version!==query.lineVersion||line.beat_id!==query.beatId||scene.id!==query.sceneId||episode.id!==query.episodeId||line.speaker_id!==query.speakerId||line.kind!==query.kind)throw new LineCommentSourceError('SOURCE_CHANGED','observed line binding');
  return {projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion,episodeId:episode.id,sceneId:scene.id,line};
}

/** Capture authoritative native ancestry only after all caller-supplied source expectations agree. */
export function createLineCommentAnchor(head:StoryboardPackage,writeVersion:number,command:CreateLineComment):LineCommentAnchor{
  requireHeadRevision(head,writeVersion);
  const parsed=CreateLineCommentSchema.safeParse(command);
  if(!parsed.success)throw new LineCommentSourceError('INVALID_INPUT','create selection');
  const input=parsed.data;
  if(input.expectedSnapshotRevision!==head.revision.number||input.expectedWriteVersion!==writeVersion)throw new LineCommentSourceError('SOURCE_CHANGED','snapshot expectation');
  const line=findUnique(head.lines,input.lineId);
  if(!line)throw new LineCommentSourceError('NOT_FOUND','source line');
  if(line.version!==input.lineVersion)throw new LineCommentSourceError('SOURCE_CHANGED','line expectation');
  if(input.end>line.text.length||splitSurrogate(line.text,input.start)||splitSurrogate(line.text,input.end))throw new LineCommentSourceError('INVALID_INPUT','UTF-16 selection');
  if(!selectedTextMatches(line.text,input))throw new LineCommentSourceError('SOURCE_CHANGED','source quote');
  const beat=findUnique(head.beats,line.beat_id),scene=beat?findUnique(head.scenes,beat.scene_id):undefined;
  const episode=scene?findUnique(head.episodes,scene.episode_id):undefined,speaker=findUnique(head.characters,line.speaker_id);
  if(!beat||!scene||!episode||!speaker)throw new LineCommentSourceError('STORAGE_FAILED','native line ancestry');
  const anchor=LineCommentAnchorSchema.safeParse({
    projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion,
    lineId:line.id,lineVersion:line.version,beatId:beat.id,sceneId:scene.id,episodeId:episode.id,speakerId:speaker.id,kind:line.kind,
    start:input.start,end:input.end,quote:input.quote,
  });
  if(!anchor.success)throw new LineCommentSourceError('STORAGE_FAILED','anchor source');
  return anchor.data;
}

/** Revisions of unrelated objects do not expire a line anchor. Changed or deleted sources are never reanchored. */
export function projectLineCommentThread(thread:LineCommentThread,head:StoryboardPackage,writeVersion:number):LineCommentThreadProjection{
  const parsed=LineCommentThreadSchema.safeParse(thread);
  if(!parsed.success)throw new LineCommentSourceError('STORAGE_FAILED','stored thread');
  return {thread:parsed.data,...projectLineCommentAnchor(parsed.data.anchor,head,writeVersion)};
}

/** Headers and full threads use the same native source comparison. */
export function projectLineCommentAnchor(input:LineCommentAnchor,head:StoryboardPackage,writeVersion:number):Omit<LineCommentThreadProjection,'thread'>{
  requireHeadRevision(head,writeVersion);
  const parsed=LineCommentAnchorSchema.safeParse(input);
  if(!parsed.success)throw new LineCommentSourceError('STORAGE_FAILED','stored anchor');
  const anchor=parsed.data,line=findUnique(head.lines,anchor.lineId);
  const base={currentLineVersion:line?.version??null,currentSnapshotRevision:head.revision.number,currentWriteVersion:writeVersion};
  if(!line)return {...base,sourceState:'deleted'};
  const beat=findUnique(head.beats,line.beat_id),scene=beat?findUnique(head.scenes,beat.scene_id):undefined;
  const episode=scene?findUnique(head.episodes,scene.episode_id):undefined,speaker=findUnique(head.characters,line.speaker_id);
  const current=head.project.id===anchor.projectId&&head.package_id===anchor.packageId&&line.version===anchor.lineVersion
    &&line.beat_id===anchor.beatId&&beat?.scene_id===anchor.sceneId&&scene?.episode_id===anchor.episodeId
    &&episode?.id===anchor.episodeId&&speaker?.id===anchor.speakerId&&line.speaker_id===anchor.speakerId
    &&line.kind===anchor.kind&&selectedTextMatches(line.text,anchor);
  return {...base,sourceState:current?'current':'changed'};
}
