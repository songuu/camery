import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';
import {StoryboardPackageV09,NativeShotSchema} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {DirectorPlanHashSchema} from './director-plan.js';
import {SHOT_BLOCKING_SHOT_BYTES} from './shot-blocking-context.js';

export const SHOT_CARD_CONTEXT_QUERY_BYTES=4096,SHOT_CARD_CONTEXT_BYTES=524288;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export const ShotCardContextQuerySchema=z.strictObject({expectedProjectId:StableId,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,shot:RevisionRef});
export type ShotCardContextQuery=z.infer<typeof ShotCardContextQuerySchema>;
export const ShotCardContextBodySchema=z.strictObject({contractVersion:z.literal(1),projectKey:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),source:z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:Revision,writeVersion:Revision,packageDigest:DirectorPlanHashSchema,readSet:z.array(RevisionRef).length(1)}),shot:NativeShotSchema.refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=SHOT_BLOCKING_SHOT_BYTES),meaning:z.literal('adopted_shot_card_context_only')});
export const ShotCardContextSchema=ShotCardContextBodySchema.extend({digest:DirectorPlanHashSchema});
export type ShotCardContext=z.infer<typeof ShotCardContextSchema>;
export class ShotCardSelectionError extends Error{override readonly name='ShotCardSelectionError';constructor(readonly code:'INVALID_INPUT'|'INPUT_LIMIT'|'CONFLICT'|'NOT_FOUND'|'INVALID_GRAPH',readonly context:string){super(`${code}: ${context}`);}}
function fail(code:ShotCardSelectionError['code'],context:string):never{throw new ShotCardSelectionError(code,context);}
export function shotCardContextMatches(query:ShotCardContextQuery,value:ShotCardContext):boolean{const s=value.source,pin=s.readSet[0];return s.projectId===query.expectedProjectId&&s.snapshotRevision===query.expectedSnapshotRevision&&s.writeVersion===query.expectedWriteVersion&&value.shot.id===query.shot.id&&value.shot.version===query.shot.version&&pin?.id===query.shot.id&&pin.version===query.shot.version;}
export function prepareShotCardContext(input:{projectKey:string;head:unknown;writeVersion:number;packageDigest:string;query:unknown}){
  const parsed=StoryboardPackageV09.safeParse(input.head),query=ShotCardContextQuerySchema.safeParse(input.query);if(!parsed.success||!query.success)fail('INVALID_INPUT','complete adopted shot card source');const head=parsed.data,q=query.data;
  if(head.revision.status!=='adopted'||head.project.id!==q.expectedProjectId||head.revision.number!==q.expectedSnapshotRevision||input.writeVersion!==q.expectedWriteVersion)fail('CONFLICT','shot card source dual versions');if(!validateAnchorNativePackage(head).valid)fail('INVALID_GRAPH','native shot card source');
  const shot=head.shots.find(row=>row.id===q.shot.id);if(!shot)fail('NOT_FOUND','adopted shot card target');if(shot.version!==q.shot.version)fail('CONFLICT','exact adopted shot card version');const result=ShotCardContextBodySchema.safeParse({contractVersion:1,projectKey:input.projectKey,source:{projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:input.writeVersion,packageDigest:input.packageDigest,readSet:[{id:shot.id,version:shot.version}]},shot,meaning:'adopted_shot_card_context_only'});if(!result.success||new TextEncoder().encode(JSON.stringify(result.data)).byteLength>SHOT_CARD_CONTEXT_BYTES-2048)fail('INPUT_LIMIT','complete original shot card context');return result.data;
}
