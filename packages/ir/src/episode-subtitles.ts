import {z} from 'zod';
import {RevisionRef,DialogueLine} from './legacy/v05-schema.js';
import {WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {EpisodeSoundSourceSchema,prepareEpisodeSound} from './episode-sound.js';
import {shotAssemblyTime,ShotAssemblyTimeSchema} from './shot-assembly.js';

export const EPISODE_SUBTITLE_REPORT_BYTES=4194304,EPISODE_SUBTITLE_TEXT_BYTES=4194304;
const Kind=DialogueLine.shape.kind,Reason=z.enum(['excluded_rendition','untimed','unresolved_cue','cue_has_issues','outside_export_range','collapsed_millisecond_interval']);
export const EpisodeSubtitleReportSchema=z.strictObject({contractVersion:z.literal(1),ruleVersion:z.literal('episode-subtitle-draft-v1'),sourceDigest:WorkbenchDraftHashSchema,episode:RevisionRef,rendition:RevisionRef,timing:EpisodeSoundSourceSchema.shape.query.shape.timing,
  entries:z.array(z.strictObject({line:RevisionRef,cue:RevisionRef,kind:Kind,speaker:RevisionRef,locked:z.boolean(),text:z.string().min(1),start:ShotAssemblyTimeSchema,end:ShotAssemblyTimeSchema,startMs:z.int().nonnegative().max(359999999),endMs:z.int().positive().max(359999999)})).max(2048),
  omissions:z.array(z.strictObject({line:RevisionRef,cue:RevisionRef.nullable(),reason:Reason})).max(18432),
  timeDiagnostics:z.array(z.strictObject({code:z.string(),where:z.string(),message:z.string()})).max(32768),rounding:z.literal('nearest_millisecond_half_up_collapsed_intervals_omitted'),alignment:z.literal('declared_cue_whole_sentence_not_word_aligned'),meaning:z.literal('subtitle_draft_only_not_delivery_acceptance')});
export type EpisodeSubtitleReport=z.infer<typeof EpisodeSubtitleReportSchema>;
export const EpisodeSubtitleReportSubmissionCommandSchema=z.strictObject({contractVersion:z.literal(1),operation:z.literal('episode_subtitle_report_submission'),requestKey:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),sourceDigest:WorkbenchDraftHashSchema,episode:RevisionRef,rendition:RevisionRef,action:z.enum(['submit_for_review','hold','request_recheck']),reason:z.string().min(1).max(2000),authorization:z.literal('not_evaluated'),dispatch:z.literal('not_requested'),meaning:z.literal('episode_subtitle_report_submission_command_declaration_only')});
export type EpisodeSubtitleReportSubmissionCommand=z.infer<typeof EpisodeSubtitleReportSubmissionCommandSchema>;
export const EpisodeSubtitleReportServiceReceiptSchema=z.strictObject({contractVersion:z.literal(1),operation:z.literal('episode_subtitle_report_submission'),requestKey:EpisodeSubtitleReportSubmissionCommandSchema.shape.requestKey,requestDigest:WorkbenchDraftHashSchema,sourceDigest:WorkbenchDraftHashSchema,episode:EpisodeSubtitleReportSubmissionCommandSchema.shape.episode,rendition:EpisodeSubtitleReportSubmissionCommandSchema.shape.rendition,state:z.enum(['accepted','rejected','unresolved']),authorization:z.enum(['not_evaluated','verified','rejected']),serverRevision:z.string().regex(/^(?:0|[1-9]\d*)$(?![\s\S])$/).nullable(),meaning:z.literal('episode_subtitle_report_service_receipt')});
export type EpisodeSubtitleReportServiceReceipt=z.infer<typeof EpisodeSubtitleReportServiceReceiptSchema>;
const pin=(value:{id:string;version:number})=>({id:value.id,version:value.version});
/** Milliseconds are an export boundary only; exact original cue intervals remain alongside every entry. */
export function prepareEpisodeSubtitles(input:z.infer<typeof EpisodeSoundSourceSchema>):EpisodeSubtitleReport{
  const s=EpisodeSoundSourceSchema.parse(input),sound=prepareEpisodeSound(s),lines=new Map(s.lines.map(line=>[line.id,line])),speakers=new Map(s.speakers.map(row=>[row.id,row])),cues=new Map(sound.cues.map(cue=>[cue.cue.id,cue]));
  const entries:EpisodeSubtitleReport['entries']=[],omissions:EpisodeSubtitleReport['omissions']=[];
  for(const row of sound.subtitles){const line=lines.get(row.line.id)!;if(!row.eligible){omissions.push({line:row.line,cue:null,reason:'excluded_rendition'});continue;}if(!row.cues.length){omissions.push({line:row.line,cue:null,reason:'untimed'});continue;}
    for(const cue of row.cues){const resolved=cues.get(cue.id)!;if(!resolved.interval){omissions.push({line:row.line,cue,reason:'unresolved_cue'});continue;}if(resolved.intervalState!=='resolved'){omissions.push({line:row.line,cue,reason:'cue_has_issues'});continue;}
      const start=shotAssemblyTime(resolved.interval.start),end=shotAssemblyTime(resolved.interval.end),round=(value:typeof start)=>(value.numerator*2000n+value.denominator)/(value.denominator*2n);
      if(start.numerator<0n||end.numerator<0n){omissions.push({line:row.line,cue,reason:'outside_export_range'});continue;}const a=round(start),b=round(end);if(a>359999999n||b>359999999n){omissions.push({line:row.line,cue,reason:'outside_export_range'});continue;}if(a>=b){omissions.push({line:row.line,cue,reason:'collapsed_millisecond_interval'});continue;}
      entries.push({line:row.line,cue,kind:line.kind,speaker:pin(speakers.get(line.speaker_id)!),locked:line.locked,text:line.text,start:resolved.interval.start,end:resolved.interval.end,startMs:Number(a),endMs:Number(b)});
    }
  }
  entries.sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs||(a.cue.id<b.cue.id?-1:a.cue.id>b.cue.id?1:0));
  return EpisodeSubtitleReportSchema.parse({contractVersion:1,ruleVersion:'episode-subtitle-draft-v1',sourceDigest:s.digest,episode:pin(s.episode),rendition:pin(s.rendition),timing:s.query.timing,entries,omissions,timeDiagnostics:sound.issues,rounding:'nearest_millisecond_half_up_collapsed_intervals_omitted',alignment:'declared_cue_whole_sentence_not_word_aligned',meaning:'subtitle_draft_only_not_delivery_acceptance'});
}
function timecode(ms:number,vtt:boolean){const hours=Math.floor(ms/3600000),minutes=Math.floor(ms%3600000/60000),seconds=Math.floor(ms%60000/1000);return [hours,minutes,seconds].map(n=>String(n).padStart(2,'0')).join(':')+(vtt?'.':',')+String(ms%1000).padStart(3,'0');}
/** Escape markup and collapse blank paragraph separators so script text cannot manufacture another subtitle cue. Original text stays in the report. */
// oxlint-disable-next-line eslint/no-control-regex -- Subtitle text escaping intentionally replaces control characters.
function plainText(text:string){return text.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\ufeff]/g,'\ufffd').replace(/\n(?:[\t ]*\n)+/g,'\n').trim().replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
export function renderEpisodeSubtitles(input:EpisodeSubtitleReport,format:'srt'|'vtt',kind:z.infer<typeof Kind>|'all'){
  const report=EpisodeSubtitleReportSchema.parse(input),rows=report.entries.filter(row=>kind==='all'||row.kind===kind),vtt=format==='vtt';
  const body=rows.map((row,index)=>String(index+1)+'\n'+timecode(row.startMs,vtt)+' --> '+timecode(row.endMs,vtt)+'\n'+(plainText(row.text)||'\ufffd')).join('\n\n');
  const text=(vtt?'WEBVTT\n\n':'')+body+(rows.length?'\n':'');if(new TextEncoder().encode(text).byteLength>EPISODE_SUBTITLE_TEXT_BYTES)throw new Error('Complete subtitle text exceeds 4 MiB; no partial file produced');return text;
}
