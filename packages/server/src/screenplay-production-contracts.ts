import {z} from 'zod';
import {StableId,RevisionRef} from '@camery/ir';
import {Id,Hash,Integer} from '@camery/script/contracts';
import {EpisodeExecutionSchema} from '@camery/script/node';
import {ScreenplayRulesSchema} from '@camery/script/screenplay/contracts';
import {screenplayExecution} from '@camery/script/screenplay/node';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {ProductionLineageSchema} from '@camery/ir/production-lineage';

export const SCREENPLAY_PRODUCTION_BYTES=65536;
const NativeId=StableId.refine(value=>value.length===26);
export const ScreenplayProductionKeySchema=z.strictObject({tenantId:Id,projectId:Id,productionId:Id});
const ScreenplayProductionIntentV1Schema=ScreenplayProductionKeySchema.extend({version:z.literal(1),authorId:Id,
  target:z.strictObject({tenantId:NativeId,projectId:NativeId}),packageId:NativeId,
  outline:z.strictObject({plan:RevisionRef,sourceDigest:Hash}),
  episodes:z.array(z.strictObject({id:NativeId,version:Integer.min(1),number:Integer.min(1).max(100),episodePlan:RevisionRef})).min(1).max(100),
  rules:ScreenplayRulesSchema,notes:z.string().min(1).max(2000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0')),execution:EpisodeExecutionSchema});
const ScreenplayProductionIntentV2Schema=ScreenplayProductionIntentV1Schema.extend({version:z.literal(2),launch:z.strictObject({expectedSnapshotRevision:Integer.min(1),expectedPackageDigest:Hash,expectedContextDigest:Hash,expectedPresetDigest:Hash})});
const ScreenplayProductionIntentV3Schema=ScreenplayProductionIntentV2Schema.extend({version:z.literal(3),upstream:ProductionLineageSchema});
export const ScreenplayProductionIntentSchema=z.discriminatedUnion('version',[ScreenplayProductionIntentV1Schema,ScreenplayProductionIntentV2Schema,ScreenplayProductionIntentV3Schema]);
export type ScreenplayProductionKey=z.infer<typeof ScreenplayProductionKeySchema>;
export type ScreenplayProductionIntent=z.infer<typeof ScreenplayProductionIntentSchema>;
export const screenplayProductionDigest=(input:unknown)=>projectCommandDigest(input,SCREENPLAY_PRODUCTION_BYTES);
export function captureScreenplayProductionIntent(input:unknown):Readonly<ScreenplayProductionIntent>{
  const intent=captureProjectCommand(ScreenplayProductionIntentSchema,input,'screenplay production intent',SCREENPLAY_PRODUCTION_BYTES);
  const episodeIds=new Set<string>(),planIds=new Set<string>();
  for(const [index,episode] of intent.episodes.entries()){
    // A prefix beginning at episode one has no implicit, untracked predecessor or skipped human gate.
    if(episode.number!==index+1||episodeIds.has(episode.id)||planIds.has(episode.episodePlan.id))throw new ProjectApplicationError('INVALID_INPUT','contiguous screenplay production episodes');
    episodeIds.add(episode.id);planIds.add(episode.episodePlan.id);
  }
  if(intent.version!==1&&intent.launch.expectedPresetDigest!==projectCommandDigest(screenplayExecution(intent.execution),32768))throw new ProjectApplicationError('INVALID_INPUT','screenplay production original execution pin');
  if(intent.version===3&&intent.upstream.sourceDigest!==intent.outline.sourceDigest)throw new ProjectApplicationError('INVALID_INPUT','screenplay production upstream source pin');
  return captureProjectCommand(ScreenplayProductionIntentSchema,{...intent,execution:screenplayExecution(intent.execution)},'canonical screenplay production intent',SCREENPLAY_PRODUCTION_BYTES);
}
/** Identity excludes mutable head revisions, configuration digests, clocks and polling attempts. */
export function screenplayProductionEpisodeIdentity(intent:ScreenplayProductionIntent,episodeId:string){
  const hash=screenplayProductionDigest({tenantId:intent.tenantId,projectId:intent.projectId,productionId:intent.productionId,episodeId});
  return Object.freeze({runId:'production-run-'+hash,candidateId:'production-candidate-'+hash});
}
