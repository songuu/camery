import type {StoryboardPackage} from '@camery/ir';
import type {FormalScriptExportHeader} from '@camery/ir/formal-script';
import {ProjectApplicationError} from './intent-contracts.js';

export interface FormalLineBookEntry{
  scene:StoryboardPackage['scenes'][number];beat:StoryboardPackage['beats'][number];
  line:StoryboardPackage['lines'][number];speaker:StoryboardPackage['characters'][number];
}
type Source=Pick<FormalScriptExportHeader,'projectKey'|'projectId'|'packageId'|'schemaVersion'|'snapshotRevision'|'writeVersion'>;
interface Input{source:Source;tenantId:string;subjectId:string;episode:FormalScriptExportHeader['episode'];beatCount:number;lockedLineCount:number;entries:readonly FormalLineBookEntry[]}
const columns=['record_type','tenant_id','project_key','native_project_id','package_id','schema_version','snapshot_revision','write_version','subject_id','episode_id','episode_version','episode_order_key','episode_order_key_json','episode_title','episode_title_json','target_seconds','scene_count','beat_count','line_count','locked_line_count','adoption_proof','handoff_proof','timing_measured','sequence','scene_id','scene_version','scene_order_key','scene_order_key_json','scene_title','scene_title_json','beat_id','beat_version','beat_order_key','beat_order_key_json','beat_kind','line_id','line_version','line_order_key','line_order_key_json','speaker_id','speaker_version','speaker_name','speaker_name_json','voice_kind','line_locked','only_rendition_ids_json','text','text_json','delivery','delivery_json'] as const;
type Column=typeof columns[number];
function cell(value:string|number):string{
  const original=String(value);if(!original.isWellFormed())throw new ProjectApplicationError('STORAGE_FAILED','formal line book CSV Unicode');
  // Use the screenplay CSV convention: inert readable cells, with JSON companions retaining exact authored strings.
  // oxlint-disable-next-line eslint/no-control-regex -- Keep spreadsheet-readable cells inert without changing the exact JSON companion.
  const inert=/^[\s\u0000-\u001f]*[=+\-@]/u.test(original)||/^[\t\r\n]/u.test(original)?`'${original}`:original;
  return `"${inert.replaceAll('"','""')}"`;
}
/** Entries are projected and ordered from the same complete native episode used by the TXT export. */
export function renderFormalLineBookCsv(input:Input):Buffer{
  const {source,episode,entries}=input;
  if(entries.length!==episode.lineCount||entries.filter(entry=>entry.line.locked).length!==input.lockedLineCount)throw new ProjectApplicationError('STORAGE_FAILED','formal line book CSV coverage');
  const common:Partial<Record<Column,string|number>>={tenant_id:input.tenantId,project_key:source.projectKey,native_project_id:source.projectId,package_id:source.packageId,schema_version:source.schemaVersion,snapshot_revision:source.snapshotRevision,write_version:source.writeVersion,subject_id:input.subjectId,
    episode_id:episode.id,episode_version:episode.version,episode_order_key:episode.orderKey,episode_order_key_json:JSON.stringify(episode.orderKey),episode_title:episode.title,episode_title_json:JSON.stringify(episode.title),target_seconds:episode.targetSeconds,scene_count:episode.sceneCount,beat_count:input.beatCount,line_count:episode.lineCount,locked_line_count:input.lockedLineCount,adoption_proof:'not_loaded',handoff_proof:'not_loaded',timing_measured:'false'};
  const rows=['\uFEFF'+columns.map(cell).join(',')+'\r\n'];let size=Buffer.byteLength(rows[0]!,'utf8');
  const append=(fields:Partial<Record<Column,string|number>>)=>{
    const row=columns.map(column=>cell(fields[column]??common[column]??'')).join(',')+'\r\n';size+=Buffer.byteLength(row,'utf8');
    if(size>8388608)throw new ProjectApplicationError('INPUT_LIMIT','formal complete line book CSV');rows.push(row);
  };
  // A genuine zero-line episode still carries its native source and complete counts.
  append({record_type:'source'});
  entries.forEach(({scene,beat,line,speaker},index)=>append({record_type:'line',sequence:index+1,scene_id:scene.id,scene_version:scene.version,scene_order_key:scene.order_key,scene_order_key_json:JSON.stringify(scene.order_key),scene_title:scene.title,scene_title_json:JSON.stringify(scene.title),beat_id:beat.id,beat_version:beat.version,beat_order_key:beat.order_key,beat_order_key_json:JSON.stringify(beat.order_key),beat_kind:beat.kind,
    line_id:line.id,line_version:line.version,line_order_key:line.order_key,line_order_key_json:JSON.stringify(line.order_key),speaker_id:speaker.id,speaker_version:speaker.version,speaker_name:speaker.name,speaker_name_json:JSON.stringify(speaker.name),voice_kind:line.kind,line_locked:String(line.locked),only_rendition_ids_json:JSON.stringify(line.only_rendition_ids),text:line.text,text_json:JSON.stringify(line.text),delivery:line.delivery,delivery_json:JSON.stringify(line.delivery)}));
  const bytes=Buffer.from(rows.join(''),'utf8');if(bytes.length!==size)throw new ProjectApplicationError('STORAGE_FAILED','formal line book CSV byte count');return bytes;
}
