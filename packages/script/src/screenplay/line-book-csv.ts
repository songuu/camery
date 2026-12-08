import {z} from 'zod';
import {Hash,Id} from '../contracts.js';
import {captureScreenplay} from './boundary.js';
import {SCREENPLAY_OUTPUT_BYTES,ScreenplayLineBookSchema,ScreenplayTimingSchema,ScreenplayError} from './contracts.js';
import {screenplayLineBookEntries} from './line-book-order.js';

const Input=z.strictObject({lineBook:ScreenplayLineBookSchema,timing:ScreenplayTimingSchema,source:z.strictObject({projectKey:Id,candidateId:Id,variant:z.enum(['candidate','reviewed']),outputDigest:Hash,reportDigest:Hash})});
const columns=['record_type','project_key','candidate_id','variant','output_digest','report_digest','episode_id','title','title_json','line_count','speech_profile_id','speech_profile_version','timing_basis','timing_measured','native_adoption_proof','handoff_proof','sequence','scene_id','beat_id','line_id','character_id','character_version','character_name','character_name_json','voice_kind','lip_sync','spoken_units','estimated_min_ms','estimated_max_ms','text','text_json','delivery','delivery_json'] as const;
type Column=typeof columns[number];
const MAX_BYTES=8_388_608;

/** Quote every field; readable cells are inert while JSON columns retain exact authored strings. */
function cell(value:string|number):string{
  // oxlint-disable-next-line eslint/no-control-regex -- CSV formula-injection neutralization must inspect leading control characters.
  const original=String(value),inert=/^[\s\u0000-\u001f]*[=+\-@]/u.test(original)||/^[\t\r\n]/u.test(original)?`'${original}`:original;
  return `"${inert.replaceAll('"','""')}"`;
}

export function renderScreenplayLineBookCsv(input:unknown):string{
  const operation='line book CSV export',{lineBook:book,timing,source}=captureScreenplay(Input,input,operation,SCREENPLAY_OUTPUT_BYTES);
  const invalid=(path:string):never=>{throw new ScreenplayError('INVALID_REFERENCE',operation,path);};
  if(book.episodeId!==timing.episodeId)invalid('episode');
  const entries=screenplayLineBookEntries(book,operation),estimates:Array<{units:number;duration:{minMs:number;maxMs:number}}>=[];
  const scenes=new Set<string>(),beats=new Set<string>();
  const range=(value:{minMs:number;maxMs:number},path:string)=>{if(value.minMs>value.maxMs)invalid(path);};
  range(timing.total,'timing.total');
  for(const scene of timing.scenes){
    if(scenes.has(scene.sceneId))invalid('timing.scenes');scenes.add(scene.sceneId);range(scene.total,'timing.scenes.total');
    for(const beat of scene.beats){
      if(beats.has(beat.beatId))invalid('timing.beats');beats.add(beat.beatId);range(beat.total,'timing.beats.total');range(beat.plannedPause,'timing.beats.plannedPause');
      for(const estimate of beat.lines){
        const entry=entries[estimates.length];
        if(!entry||entry.line.sceneId!==scene.sceneId||entry.line.beatId!==beat.beatId||entry.line.id!==estimate.lineId||entry.line.kind!==estimate.kind)invalid('timing.lines');
        range(estimate.duration,'timing.lines.duration');estimates.push(estimate);
      }
    }
  }
  if(estimates.length!==entries.length)invalid('timing.line coverage');
  const common:Partial<Record<Column,string|number>>={project_key:source.projectKey,candidate_id:source.candidateId,variant:source.variant,output_digest:source.outputDigest,report_digest:source.reportDigest,episode_id:book.episodeId,title:book.title,title_json:JSON.stringify(book.title),line_count:book.lineCount,speech_profile_id:timing.profile.id,speech_profile_version:timing.profile.version,timing_basis:timing.basis,timing_measured:'false',native_adoption_proof:'not_loaded',handoff_proof:'not_loaded'};
  const encoder=new TextEncoder(),rows=['\uFEFF'+columns.map(cell).join(',')+'\r\n'];let size=encoder.encode(rows[0]!).byteLength;
  const append=(fields:Partial<Record<Column,string|number>>)=>{
    const row=columns.map(column=>cell(fields[column]??common[column]??'')).join(',')+'\r\n';
    size+=encoder.encode(row).byteLength;if(size>MAX_BYTES)throw new ScreenplayError('INPUT_LIMIT',operation,'CSV');rows.push(row);
  };
  // A source row keeps provenance available even for a genuine zero-dialogue output.
  append({record_type:'source'});
  entries.forEach(({group,line},index)=>{
    const estimate=estimates[index]!;
    append({record_type:'line',sequence:line.sequence,scene_id:line.sceneId,beat_id:line.beatId,line_id:line.id,character_id:group.character.id,character_version:group.character.version,character_name:group.name,character_name_json:JSON.stringify(group.name),voice_kind:line.kind,lip_sync:line.lipSync,spoken_units:estimate.units,estimated_min_ms:estimate.duration.minMs,estimated_max_ms:estimate.duration.maxMs,text:line.text,text_json:JSON.stringify(line.text),delivery:line.delivery,delivery_json:JSON.stringify(line.delivery)});
  });
  return rows.join('');
}
