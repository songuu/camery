import {z} from 'zod';
import {RevisionRef} from './legacy/v05-schema.js';
import {StoryboardWorkbenchQuerySchema,type StoryboardWorkbench} from './storyboard-workbench.js';
import {StoryboardNativePrepareCommandSchema,type StoryboardNativePrepareCommand} from './storyboard-native-prepare.js';
import {isPlannedShotTake,shotTakeSourceIssues} from './shot-take.js';
import {WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {jsonEqual} from './storyboard-native-match.js';

export const TAKE_SWITCH_COMMAND_BYTES=65536;
export const TakeSwitchCommandSchema=StoryboardWorkbenchQuerySchema.extend({applicationId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),projectionDigest:WorkbenchDraftHashSchema,shot:RevisionRef,from:RevisionRef,to:RevisionRef,reason:z.string().min(1).max(2000).refine(value=>value.isWellFormed()&&!value.includes('\0')),preserveOriginal:z.literal(true)}).refine(value=>value.from.id!==value.to.id);
export type TakeSwitchCommand=z.infer<typeof TakeSwitchCommandSchema>;
export class TakeSwitchError extends Error{override readonly name='TakeSwitchError';constructor(readonly code:'INVALID_INPUT'|'CONFLICT'|'NOT_FOUND'|'INPUT_LIMIT',context:string){super(`${code}: ${context}`);}}
const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
export function takeSwitchQuery(command:TakeSwitchCommand){return StoryboardWorkbenchQuerySchema.parse({expectedProjectId:command.expectedProjectId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,episode:command.episode,rendition:command.rendition,timing:command.timing});}
export function prepareTakeSwitch(input:{projection:StoryboardWorkbench;command:TakeSwitchCommand;applicationId:string}):StoryboardNativePrepareCommand{
  const {projection}=input,c=TakeSwitchCommandSchema.parse(input.command);if(input.applicationId!==c.applicationId)throw new TakeSwitchError('CONFLICT','take switch application identity changed');if(projection.digest!==c.projectionDigest)throw new TakeSwitchError('CONFLICT','complete storyboard projection digest changed');
  const from=projection.takes.find(row=>same(row,c.from)),to=projection.takes.find(row=>same(row,c.to)),shot=projection.rhythm.source.shots.find(row=>same(row,c.shot));if(!from||!to||!shot)throw new TakeSwitchError('NOT_FOUND','exact take or shot');
  if(from.shot_id!==shot.id||to.shot_id!==shot.id||from.status!=='adopted'||to.status!=='candidate'||isPlannedShotTake(to))throw new TakeSwitchError('CONFLICT','switch requires adopted source and concrete candidate on one shot');
  const segmentMap=new Map(projection.segments.map(row=>[row.value.id+'/'+row.value.version,row.value])),assetMap=new Map(projection.assets.map(row=>[row.value.id+'/'+row.value.version,row.value]));
  const sourceIssues=(take:typeof from)=>{const segment=segmentMap.get(take.segment_revision_id.id+'/'+take.segment_revision_id.version),asset=take.media_asset_id?assetMap.get(take.media_asset_id.id+'/'+take.media_asset_id.version):null;if(!segment||!asset||isPlannedShotTake(take))return ['SOURCE_UNAVAILABLE'];return shotTakeSourceIssues(take,shot,segment,asset).map(issue=>issue.code);};
  if(sourceIssues(to).length)throw new TakeSwitchError('CONFLICT','candidate exact source is incomplete');
  const fromValue={...from,status:'candidate' as const},toValue={...to,status:'adopted' as const};if(jsonEqual(fromValue,from)||jsonEqual(toValue,to))throw new TakeSwitchError('INVALID_INPUT','switch must change statuses');
  const command=StoryboardNativePrepareCommandSchema.parse({applicationId:input.applicationId,expectedProjectId:c.expectedProjectId,expectedSnapshotRevision:c.expectedSnapshotRevision,expectedWriteVersion:c.expectedWriteVersion,edits:[{collection:'shot_takes',change:{kind:'revise',expectedVersion:from.version,value:fromValue}},{collection:'shot_takes',change:{kind:'revise',expectedVersion:to.version,value:toValue}}]});return command;
}
