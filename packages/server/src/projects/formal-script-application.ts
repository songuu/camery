import {authorize,parseIdentity} from '@camery/access';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {StoryboardPackage,ContinuitySnapshot} from '@camery/ir';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {FormalScriptCatalogQuerySchema,FormalScriptCatalogPageSchema,FormalScriptTextQuerySchema,FormalScriptTextPageSchema,FormalScriptLedgerQuerySchema,FormalScriptLedgerPageSchema,FormalScriptEpisodeQuerySchema,FormalScriptEpisodeSchema} from '@camery/ir/formal-script';
import {ProjectApplicationError} from './intent-contracts.js';
import {renderFormalLineBookCsv,type FormalLineBookEntry} from './formal-line-book-csv.js';
import type {ProjectApplicationOptions} from './options.js';
import {captureProjectCommand} from './project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from './read-cursor.js';
import {fitSharedRows} from './shared-candidate-values.js';
import {FormalScriptExportQuerySchema,FormalScriptExportHeaderSchema,FormalScriptExportValueQuerySchema,FormalScriptExportValuePageSchema,type FormalScriptExportQuery} from '@camery/ir/formal-script';

type Options=Pick<ProjectApplicationOptions,'tenantId'|'identities'|'reads'>;
interface Context{subject:unknown;projectId:string}
const offsetSchema=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
const capture=<S extends z.ZodType>(schema:S,value:unknown)=>captureProjectCommand(schema,value,'formal script input',32768);
function fail(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','formal script '+operation);}
const compare=(left:{order_key:string;id:string},right:{order_key:string;id:string})=>left.order_key<right.order_key?-1:left.order_key>right.order_key?1:left.id<right.id?-1:left.id>right.id?1:0;
function indexes(head:StoryboardPackage){
  return {scenes:new Map(head.scenes.map(row=>[row.id,row])),beats:new Map(head.beats.map(row=>[row.id,row])),characters:new Map(head.characters.map(row=>[row.id,row])),locations:new Map(head.locations.map(row=>[row.id,row]))};
}
function episodeHeader(head:StoryboardPackage,episode:StoryboardPackage['episodes'][number],ix:ReturnType<typeof indexes>){
  const ledgers='continuity_snapshots' in head?head.continuity_snapshots:[];
  const lineCount=head.lines.filter(line=>{const beat=ix.beats.get(line.beat_id),scene=beat?ix.scenes.get(beat.scene_id):undefined;if(!scene)fail('episode line ancestry');return scene.episode_id===episode.id;}).length;
  return {id:episode.id,version:episode.version,title:episode.title,orderKey:episode.order_key,targetSeconds:episode.target_seconds,sceneCount:head.scenes.filter(scene=>scene.episode_id===episode.id).length,lineCount,ledgerCount:ledgers.filter(ledger=>ledger.episode_id===episode.id).length};
}
function versions(head:StoryboardPackage){
  const result=new Map<string,number>();
  for(const values of Object.values(head))if(Array.isArray(values))for(const row of values)if(row&&typeof row==='object'&&'id' in row&&typeof row.id==='string'&&'version' in row&&typeof row.version==='number'){
    if(result.has(row.id))fail('native object identity');result.set(row.id,row.version);
  }
  return result;
}
function dependencies(snapshot:ContinuitySnapshot,current:Map<string,number>){return snapshot.based_on.map(ref=>{const version=current.get(ref.id)??null;return {id:ref.id,version:ref.version,currentVersion:version,state:version===null?'missing' as const:version===ref.version?'current' as const:'changed' as const};});}
function ledgerHeader(snapshot:ContinuitySnapshot,head:StoryboardPackage,current:Map<string,number>){
  if(snapshot.ledger.projectId!==head.project.id||snapshot.ledger.packageId!==head.package_id||snapshot.ledger.episodeId!==snapshot.episode_id||!head.episodes.some(episode=>episode.id===snapshot.episode_id))fail('ledger source binding');
  const pins=dependencies(snapshot,current),dependenciesState=pins.some(pin=>pin.state==='missing')?'missing' as const:pins.some(pin=>pin.state==='changed')?'changed' as const:'current' as const;
  return {id:snapshot.id,version:snapshot.version,episodeId:snapshot.episode_id,recordedSnapshotRevision:snapshot.ledger.snapshotRevision,dependencyCount:pins.length,dependenciesState,counts:{facts:snapshot.ledger.facts.length,knowledge:snapshot.ledger.knowledge.length,characters:snapshot.ledger.characters.length,threads:snapshot.ledger.threads.length},adoptionProof:'not_loaded' as const};
}
function splitPair(text:string,index:number){return index>0&&index<text.length&&text.charCodeAt(index-1)>=0xD800&&text.charCodeAt(index-1)<=0xDBFF&&text.charCodeAt(index)>=0xDC00&&text.charCodeAt(index)<=0xDFFF;}

/** Native reading only. Presence and direct dependency pins never stand in for a source adoption/handoff proof. */
export class FormalScriptApplication{
  constructor(private readonly options:Options){}
  private async current(input:Context,expected:{expectedSnapshotRevision:number;expectedWriteVersion:number}){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.options.tenantId,projectId,'project:read');
    const binding=await this.options.identities.resolveProject({tenantId:this.options.tenantId,projectId});if(binding.tenantId!==this.options.tenantId||binding.projectId!==projectId)fail('business project binding');
    const stored=await this.options.reads.head(binding.versionKey);if(!stored)throw new ProjectApplicationError('NOT_FOUND','formal project');
    const {head,writeVersion}=stored;if(head.project.id!==binding.versionKey.projectId||head.revision.status!=='adopted')fail('native project binding');
    if(head.revision.number!==expected.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','formal script source');
    if(writeVersion!==expected.expectedWriteVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','formal script source');
    return {head,subject,source:{contractVersion:1 as const,projectKey:projectId,projectId:head.project.id,packageId:head.package_id,schemaVersion:head.schema_version,snapshotRevision:head.revision.number,writeVersion}};
  }
  private binding(context:Awaited<ReturnType<FormalScriptApplication['current']>>,kind:string,query:unknown){return {kind,source:context.source,userId:context.subject.userId,sessionId:context.subject.sessionId,query};}
  /** Rebuild the complete episode from one adopted native head; page filters never select export contents. */
  private async exportFrame(input:Context,query:FormalScriptExportQuery){
    const context=await this.current(input,query),{head}=context,episode=head.episodes.find(row=>row.id===query.episodeId);if(!episode)throw new ProjectApplicationError('NOT_FOUND','formal export episode');if(episode.version!==query.episodeVersion)throw new ProjectApplicationError('CONFLICT','formal export episode version');
    const ix=indexes(head),scenes=head.scenes.filter(row=>row.episode_id===episode.id).sort(compare),sceneIds=new Set(scenes.map(row=>row.id));
    const beats=head.beats.filter(row=>{if(!ix.scenes.has(row.scene_id))fail('export beat ancestry');return sceneIds.has(row.scene_id);}),beatIds=new Set(beats.map(row=>row.id));
    const lines=head.lines.filter(row=>{if(!ix.beats.has(row.beat_id))fail('export line ancestry');return beatIds.has(row.beat_id);}),info=episodeHeader(head,episode,ix),lockedLineCount=lines.filter(row=>row.locked).length;
    const orderedBeats=scenes.flatMap(scene=>beats.filter(row=>row.scene_id===scene.id).sort(compare).map(beat=>({scene,beat})));
    const lineEntries:FormalLineBookEntry[]=orderedBeats.flatMap(({scene,beat})=>lines.filter(row=>row.beat_id===beat.id).sort(compare).map(line=>{const speaker=ix.characters.get(line.speaker_id);if(!speaker)fail('export line speaker');return {scene,beat,line,speaker};}));
    if(orderedBeats.length!==beats.length||lineEntries.length!==lines.length)fail('export complete episode coverage');
    const headerFor=(bytes:Buffer,format:'utf8_txt'|'utf8_csv')=>captureProjectCommand(FormalScriptExportHeaderSchema,{...context.source,tenantId:this.options.tenantId,subjectId:context.subject.userId,kind:format==='utf8_csv'?'native_episode_line_book_snapshot':'native_episode_text_snapshot',format,episode:info,beatCount:beats.length,lockedLineCount,byteLength:bytes.length,digest:createHash('sha256').update(bytes).digest('hex'),sourceStatus:'native_snapshot_read',adoptionProof:'not_loaded',handoffProof:'not_loaded',timingMeasured:false,readOnly:true},'formal export header',32768);
    if(query.format==='utf8_csv'){
      const bytes=renderFormalLineBookCsv({source:context.source,tenantId:this.options.tenantId,subjectId:context.subject.userId,episode:info,beatCount:beats.length,lockedLineCount,entries:lineEntries});
      return {context,bytes,header:headerFor(bytes,'utf8_csv')};
    }
    const blocks:string[]=[];let byteLength=1;
    const append=(text:string)=>{if(!text.isWellFormed())fail('export original Unicode');byteLength+=Buffer.byteLength(text,'utf8')+(blocks.length?2:0);if(byteLength>8388608)throw new ProjectApplicationError('INPUT_LIMIT','formal complete episode TXT');blocks.push(text);};
    append(`CAMERY / 原生整集剧本记录\n业务项目：${context.source.projectKey}\n原生项目：${head.project.id}\n原生包：${head.package_id}\nSchema：${head.schema_version}\n正式快照：${context.source.snapshotRevision} · 写版本：${context.source.writeVersion}\n分集：${episode.title}\n原分集：${episode.id} / v${episode.version} · 原顺序 ${episode.order_key}\n目标时长：${episode.target_seconds} 秒（创作目标，非实测）\n完整场景 ${scenes.length} · 节拍 ${beats.length} · 台词 ${lines.length} · 本次快照锁定台词 ${lockedLineCount}\n原生已存四账快照数：${info.ledgerCount}（完整账本、采用及交接证明未加载）\n本文件保留场景正文与独立节拍／台词对象，两者可能包含重复叙述；不是成片质量、完整定稿审批或法律签核证明。`);
    if(scenes.length===0)append('本次正式快照的该分集尚无场景对象；空内容不表示剧本已完成。');
    const voices={on_screen:'画内对白',inner_monologue:'内心独白',off_screen:'画外对白',narration:'旁白'} as const;let exportedBeats=0,exportedLines=0;
    for(const[sceneIndex,scene]of scenes.entries()){
      const location=scene.location_id?ix.locations.get(scene.location_id):null;if(scene.location_id&&!location)fail('export scene location');
      append(`【场景 ${sceneIndex+1}】${scene.title}\n原场景：${scene.id} / v${scene.version} · 原顺序 ${scene.order_key}\n场地：${location?`${location.name} · ${location.id} / v${location.version}`:'null · 未指定'}\n开场状态原文：\n${scene.start_state}\n结束状态原文：\n${scene.end_state}\n原生场景正文：\n${scene.script_text}`);
      for(const[beatIndex,beat]of orderedBeats.filter(entry=>entry.scene.id===scene.id).map(entry=>entry.beat).entries()){
        exportedBeats++;append(`［节拍 ${sceneIndex+1}.${beatIndex+1}］${beat.id} / v${beat.version}\n原顺序：${beat.order_key} · 原类别：${beat.kind} · 必需：${beat.required}\n原生节拍摘要：\n${beat.summary}`);
        for(const {line,speaker} of lineEntries.filter(entry=>entry.beat.id===beat.id)){
          exportedLines++;
          append(`[${String(exportedLines).padStart(4,'0')}] ${voices[line.kind]} · ${speaker!.name}\n说话人：${speaker!.id} / v${speaker!.version}\n原台词：${line.id} / v${line.version} · 原顺序 ${line.order_key}\n原锁定状态：${line.locked?'已锁定':'未锁定'}\n限定表现版本：${line.only_rendition_ids===null?'null · 未限定':JSON.stringify(line.only_rendition_ids)}\n演绎原文：\n${line.delivery}\n台词原文：\n${line.text}`);
        }
      }
    }
    if(exportedBeats!==beats.length||exportedLines!==lines.length||info.sceneCount!==scenes.length||info.lineCount!==lines.length)fail('export complete episode coverage');
    const bytes=Buffer.from(blocks.join('\n\n')+'\n','utf8');if(bytes.length!==byteLength)fail('export byte count');
    return {context,bytes,header:headerFor(bytes,'utf8_txt')};
  }
  async exportHeader(input:Context&{command:unknown}){return (await this.exportFrame(input,capture(FormalScriptExportQuerySchema,input.command))).header;}
  async exportValue(input:Context&{command:unknown}){
    const query=capture(FormalScriptExportValueQuerySchema,input.command),frame=await this.exportFrame(input,query);if(query.expectedDigest!==frame.header.digest||query.expectedByteLength!==frame.bytes.length)throw new ProjectApplicationError('CONFLICT','formal export document changed');
    const address={episodeId:query.episodeId,episodeVersion:query.episodeVersion,digest:query.expectedDigest,total:query.expectedByteLength,...(query.format==='utf8_csv'?{format:'utf8_csv'}:{})},binding=this.binding(frame.context,'formal-script-export',address),start=query.cursor?decodeReadCursor(binding,query.cursor,offsetSchema).offset:0;
    if(start>=frame.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','formal export byte position');const end=Math.min(start+262144,frame.bytes.length);
    return captureProjectCommand(FormalScriptExportValuePageSchema,{...frame.context.source,tenantId:this.options.tenantId,subjectId:frame.context.subject.userId,episodeId:query.episodeId,episodeVersion:query.episodeVersion,digest:frame.header.digest,total:frame.bytes.length,offset:start,data:frame.bytes.subarray(start,end).toString('base64url'),nextCursor:end<frame.bytes.length?encodeReadCursor(binding,{offset:end}):null},'formal export byte page',983040);
  }
  private page<S extends z.ZodType>(schema:S,rows:unknown[],binding:unknown,cursor:string|undefined,limit:number,build:(items:unknown[],total:number,nextCursor:string|null)=>unknown){
    const start=cursor?decodeReadCursor(binding,cursor,offsetSchema).offset:0;
    if(start>=rows.length&&start!==0)throw new ProjectApplicationError('INVALID_INPUT','formal script page position');
    return fitSharedRows(schema,rows.slice(start,start+limit),items=>build(items,rows.length,start+items.length<rows.length?encodeReadCursor(binding,{offset:start+items.length}):null));
  }
  async catalog(input:Context&{command:unknown}){
    const query=capture(FormalScriptCatalogQuerySchema,input.command),context=await this.current(input,query),{head}=context,ix=indexes(head),ledgers='continuity_snapshots' in head?head.continuity_snapshots:[];
    if(query.episodeId&&!head.episodes.some(row=>row.id===query.episodeId))throw new ProjectApplicationError('NOT_FOUND','formal episode');
    if(query.sceneId&&ix.scenes.get(query.sceneId)?.episode_id!==query.episodeId)throw new ProjectApplicationError('NOT_FOUND','formal scene');
    if(query.speakerId&&!ix.characters.has(query.speakerId))throw new ProjectApplicationError('NOT_FOUND','formal speaker');
    const lineScene=(line:StoryboardPackage['lines'][number])=>{const beat=ix.beats.get(line.beat_id),scene=beat?ix.scenes.get(beat.scene_id):undefined;if(!scene)fail('line ancestry');return scene;};
    const beatScene=(beat:StoryboardPackage['beats'][number])=>{const scene=ix.scenes.get(beat.scene_id);if(!scene)fail('beat ancestry');return scene;};
    const lines=head.lines.filter(row=>(!query.episodeId||lineScene(row).episode_id===query.episodeId)&&(!query.sceneId||lineScene(row).id===query.sceneId)&&(!query.speakerId||row.speaker_id===query.speakerId));
    const scenes=head.scenes.filter(row=>row.episode_id===query.episodeId),beats=head.beats.filter(row=>beatScene(row).episode_id===query.episodeId&&(!query.sceneId||row.scene_id===query.sceneId));
    const pins=versions(head);let rows:unknown[];
    if(query.collection==='episodes')rows=[...head.episodes].sort(compare).map(row=>episodeHeader(head,row,ix));
    else if(query.collection==='scenes')rows=[...scenes].sort(compare).map(row=>({id:row.id,version:row.version,episodeId:row.episode_id,title:row.title,orderKey:row.order_key,locationId:row.location_id,locationName:row.location_id?ix.locations.get(row.location_id)?.name??fail('scene location'):null,beatCount:beats.filter(beat=>beat.scene_id===row.id).length,lineCount:lines.filter(line=>lineScene(line).id===row.id).length,textLength:row.script_text.length,startStateLength:row.start_state.length,endStateLength:row.end_state.length}));
    else if(query.collection==='beats')rows=[...beats].sort((left,right)=>compare(beatScene(left),beatScene(right))||compare(left,right)).map(row=>({id:row.id,version:row.version,sceneId:row.scene_id,orderKey:row.order_key,kind:row.kind,required:row.required,summaryLength:row.summary.length,lineCount:lines.filter(line=>line.beat_id===row.id).length}));
    else if(query.collection==='lines')rows=[...lines].sort((left,right)=>compare(lineScene(left),lineScene(right))||compare(ix.beats.get(left.beat_id)!,ix.beats.get(right.beat_id)!)||compare(left,right)).map(row=>{const speaker=ix.characters.get(row.speaker_id);if(!speaker)fail('line speaker');return {id:row.id,version:row.version,sceneId:lineScene(row).id,beatId:row.beat_id,orderKey:row.order_key,speaker:{id:speaker.id,version:speaker.version,name:speaker.name},kind:row.kind,locked:row.locked,textLength:row.text.length,deliveryLength:row.delivery.length,onlyRenditionIds:row.only_rendition_ids};});
    else rows=ledgers.filter(row=>row.episode_id===query.episodeId).sort((left,right)=>left.id<right.id?-1:left.id>right.id?1:0).map(row=>ledgerHeader(row,head,pins));
    const filters={collection:query.collection,episodeId:query.episodeId??null,sceneId:query.sceneId??null,speakerId:query.speakerId??null},binding=this.binding(context,'formal-script-catalog',filters);
    return this.page(FormalScriptCatalogPageSchema,rows,binding,query.cursor,query.limit??20,(items,total,nextCursor)=>({...context.source,...filters,total,items,nextCursor}));
  }
  async episode(input:Context&{command:unknown}){
    const query=capture(FormalScriptEpisodeQuerySchema,input.command),context=await this.current(input,query),episode=context.head.episodes.find(row=>row.id===query.episodeId);if(!episode)throw new ProjectApplicationError('NOT_FOUND','formal target episode');
    return captureProjectCommand(FormalScriptEpisodeSchema,{...context.source,episode:episodeHeader(context.head,episode,indexes(context.head))},'formal target episode response',983040);
  }
  async text(input:Context&{command:unknown}){
    const query=capture(FormalScriptTextQuerySchema,input.command),context=await this.current(input,query),{head}=context,ix=indexes(head),object=head[query.collection].find(row=>row.id===query.objectId);
    if(!object)throw new ProjectApplicationError('NOT_FOUND','formal text object');
    const scene=query.collection==='scenes'?ix.scenes.get(object.id):query.collection==='beats'?ix.scenes.get(('scene_id' in object?object.scene_id:'')):ix.scenes.get(ix.beats.get('beat_id' in object?object.beat_id:'')?.scene_id??'');
    if(!scene||scene.episode_id!==query.episodeId)throw new ProjectApplicationError('NOT_FOUND','formal text episode');
    if(object.version!==query.objectVersion)throw new ProjectApplicationError('CONFLICT','formal text version');
    const text=(object as unknown as Record<string,unknown>)[query.field];if(typeof text!=='string')fail('native text field');
    const address={episodeId:query.episodeId,collection:query.collection,objectId:query.objectId,objectVersion:query.objectVersion,field:query.field},binding=this.binding(context,'formal-script-text',address),start=query.cursor?decodeReadCursor(binding,query.cursor,offsetSchema).offset:0;
    if(start>text.length||query.cursor&&start===text.length||splitPair(text,start))throw new ProjectApplicationError('INVALID_INPUT','formal text position');
    let end=Math.min(start+(query.limit??4000),text.length);if(splitPair(text,end))end--;
    return captureProjectCommand(FormalScriptTextPageSchema,{...context.source,...address,total:text.length,start,end,text:text.slice(start,end),nextCursor:end<text.length?encodeReadCursor(binding,{offset:end}):null},'formal text response',983040);
  }
  async ledger(input:Context&{command:unknown}){
    const query=capture(FormalScriptLedgerQuerySchema,input.command),context=await this.current(input,query),snapshots='continuity_snapshots' in context.head?context.head.continuity_snapshots:[],snapshot=snapshots.find(row=>row.id===query.snapshotId&&row.episode_id===query.episodeId);
    if(!snapshot)throw new ProjectApplicationError('NOT_FOUND','formal typed ledger');if(snapshot.version!==query.snapshotVersion)throw new ProjectApplicationError('CONFLICT','formal ledger version');
    const current=versions(context.head),header=ledgerHeader(snapshot,context.head,current),rows=query.section==='dependencies'?dependencies(snapshot,current):snapshot.ledger[query.section],address={episodeId:query.episodeId,snapshotId:query.snapshotId,snapshotVersion:query.snapshotVersion,section:query.section},binding=this.binding(context,'formal-script-ledger',address);
    return this.page(FormalScriptLedgerPageSchema,rows,binding,query.cursor,query.limit??20,(items,total,nextCursor)=>({...context.source,...address,dependenciesState:header.dependenciesState,adoptionProof:'not_loaded',items,total,nextCursor}));
  }
}
