import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {RhythmQuerySchema,RhythmReportSchema,rhythmReportMatches,type RhythmReport} from './rhythm-strip.js';
import {RhythmPlanSchema,RhythmPlanMarkersSchema,rhythmPlanReadSet,RhythmPlanError,RHYTHM_NATIVE_COMMAND_BYTES,type RhythmPlan} from './rhythm-plan.js';
import {jsonEqual} from './storyboard-native-match.js';

const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const RhythmNativePrepareCommandSchema=RhythmQuerySchema.extend({applicationId:Key,reportDigest:Hash,edit:z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('create'),id:StableId,markers:RhythmPlanMarkersSchema.min(1)}),
  z.strictObject({kind:z.literal('revise'),id:StableId,expectedVersion:z.int().positive().max(Number.MAX_SAFE_INTEGER),markers:RhythmPlanMarkersSchema})
])}).refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=RHYTHM_NATIVE_COMMAND_BYTES);
export type RhythmNativePrepareCommand=z.infer<typeof RhythmNativePrepareCommandSchema>;
export const rhythmQueryFromCommand=(command:RhythmNativePrepareCommand)=>RhythmQuerySchema.parse({expectedProjectId:command.expectedProjectId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,episode:command.episode,rendition:command.rendition,timing:command.timing});
const Envelope=z.strictObject({changeId:StableId,operationId:StableId,authorId:StableId});
export function rhythmPlanForReport(report:RhythmReport,command:RhythmNativePrepareCommand,version=1):RhythmPlan{
  if(report.digest!==command.reportDigest||!rhythmReportMatches(rhythmQueryFromCommand(command),report))throw new RhythmPlanError('CONFLICT','original complete rhythm report');
  const s=report.source,source={episodes:[s.episode],renditions:[s.rendition],scenes:s.scenes,shots:s.shots},basis=rhythmPlanReadSet(source,command.episode.id,command.rendition.id,command.timing,command.edit.markers);
  return RhythmPlanSchema.parse({id:command.edit.id,version,basedOn:{projectId:s.projectId,packageId:s.packageId,snapshotRevision:s.snapshotRevision,timing:command.timing,...basis},markers:command.edit.markers});
}
/** Host-owned original source and one versioned annotation candidate; no adoption or media operation. */
export function prepareNativeRhythmChange(input:{head:unknown;report:RhythmReport;command:RhythmNativePrepareCommand;changeId:string;operationId:string;authorId:string}){
  const head=StoryboardPackageV09.parse(input.head),command=RhythmNativePrepareCommandSchema.parse(input.command),report=RhythmReportSchema.parse(input.report),ids=Envelope.parse({changeId:input.changeId,operationId:input.operationId,authorId:input.authorId});
  if(head.revision.status!=='adopted'||head.project.id!==command.expectedProjectId||head.package_id!==report.source.packageId||head.revision.number!==command.expectedSnapshotRevision)throw new RhythmPlanError('CONFLICT','actual adopted rhythm baseline');
  if(!validateAnchorNativePackage(head).valid)throw new RhythmPlanError('INVALID_GRAPH','actual rhythm graph');
  const proposed=rhythmPlanForReport(report,command),basis=rhythmPlanReadSet(head,command.episode.id,command.rendition.id,command.timing,command.edit.markers);if(!jsonEqual(basis.readSet,proposed.basedOn.readSet))throw new RhythmPlanError('CONFLICT','actual complete marked sources');
  const occupied=new Set([head.package_id,head.project.id]);for(const rows of Object.values(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);
  if(ids.changeId===ids.operationId||occupied.has(ids.changeId)||occupied.has(ids.operationId)||ids.changeId===command.edit.id||ids.operationId===command.edit.id)throw new RhythmPlanError('CONFLICT','rhythm command identity collision');
  const plans=head.rhythm_plans??[],preview=structuredClone(head),readSet=[...proposed.basedOn.readSet];let operation:z.infer<typeof ChangeSetV09>['ops'][number];
  if(command.edit.kind==='create'){if(occupied.has(proposed.id)||plans.some(row=>row.basedOn.episode.id===command.episode.id&&row.basedOn.rendition.id===command.rendition.id))throw new RhythmPlanError('CONFLICT','rhythm identity or episode/video already has a plan');preview.rhythm_plans=[...plans,proposed];operation={op:'add',op_id:ids.operationId,collection:'rhythm_plans',value:proposed};}
  else{const edit=command.edit,before=plans.find(row=>row.id===edit.id);if(!before)throw new RhythmPlanError('NOT_FOUND','original rhythm plan');if(before.version!==edit.expectedVersion||before.basedOn.episode.id!==command.episode.id||before.basedOn.rendition.id!==command.rendition.id)throw new RhythmPlanError('CONFLICT','original rhythm identity, scope and version');if(before.version>=Number.MAX_SAFE_INTEGER)throw new RhythmPlanError('INPUT_LIMIT','rhythm object version increment');const value={...proposed,version:before.version};if(jsonEqual(value,before))throw new RhythmPlanError('CONFLICT','unchanged rhythm plan');readSet.push({id:before.id,version:before.version});preview.rhythm_plans=plans.map(row=>row.id===before.id?{...value,version:before.version+1}:row);operation={op:'replace',op_id:ids.operationId,collection:'rhythm_plans',target:before.id,value};}
  if(head.revision.number>=Number.MAX_SAFE_INTEGER)throw new RhythmPlanError('INPUT_LIMIT','rhythm snapshot increment');preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};const checked=validateAnchorNativePackage(preview);if(!checked.valid)throw new RhythmPlanError(checked.errors.some(row=>row.code==='RHYTHM_INPUT_LIMIT')?'INPUT_LIMIT':'INVALID_GRAPH','proposed rhythm graph');
  return {request:ChangeSetV09.parse({schema_version:head.schema_version,id:ids.changeId,base_revision:head.revision.number,author:{kind:'user',id:ids.authorId},status:'candidate',base_revisions:readSet,ops:[operation]}),preview,meaning:'rhythm_native_candidate_only' as const};
}
