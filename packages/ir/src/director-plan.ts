import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';

export const DIRECTOR_SCENE_QUERY_BYTES=16_384,DIRECTOR_SCENE_CONTEXT_BYTES=983_040,DIRECTOR_PLAN_BYTES=262_144;
export const DIRECTOR_SOURCE_LIMITS=Object.freeze({beats:256,lines:1024,characters:256,readSet:1538});
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Pin=z.strictObject({id:StableId,version:Revision});
const Text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const DirectorPlanHashSchema=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const DirectorPlanStatementSchema=z.strictObject({purpose:Text(2000),emotion:Text(4000),visualMotifs:z.array(Text(1000)).max(16).refine(values=>new Set(values).size===values.length),audienceKnowledge:Text(4000),withheldKnowledge:Text(2000).nullable(),notes:z.string().max(4000).refine(value=>value.isWellFormed()&&!value.includes('\0'))});
/** Creative scene direction has its own identity/version; it does not replace screenplay text or declare measured media facts. */
export const DirectorPlanBasisSchema=z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:Revision,scene:Pin,episode:Pin,readSet:z.array(Pin).min(2).max(DIRECTOR_SOURCE_LIMITS.readSet)})
  .refine(value=>new Set(value.readSet.map(pin=>pin.id)).size===value.readSet.length&&[value.scene,value.episode].every(pin=>value.readSet.some(row=>row.id===pin.id&&row.version===pin.version)),{message:'Complete unique scene/episode source pins'});
export const DirectorPlanSchema=z.strictObject({id:StableId,version:Revision,basedOn:DirectorPlanBasisSchema,statement:DirectorPlanStatementSchema});
export type DirectorPlan=z.infer<typeof DirectorPlanSchema>;
export const DirectorSceneQuerySchema=z.strictObject({expectedProjectId:StableId,expectedSnapshotRevision:Revision,expectedWriteVersion:Revision,scene:Pin});
export type DirectorSceneQuery=z.infer<typeof DirectorSceneQuerySchema>;
export class DirectorPlanError extends Error{
  override readonly name='DirectorPlanError';
  constructor(readonly code:'INVALID_INPUT'|'INVALID_GRAPH'|'NOT_FOUND'|'CONFLICT'|'INPUT_LIMIT',readonly context:string){super(`Director plan ${code}: ${context}`);}
}
