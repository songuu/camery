import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {StoryboardPackageV09,NativeShotSchema,ChangeSetV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {ShotCardSelectionsSchema,shotCardSelectionFields} from './shot-card-selection.js';
import {DirectorPlanHashSchema} from './director-plan.js';
import {ShotCardContextQuerySchema,ShotCardContextSchema,shotCardContextMatches,ShotCardSelectionError,type ShotCardContext} from './shot-card-context.js';
import {SHOT_BLOCKING_SHOT_BYTES} from './shot-blocking-context.js';
import {jsonEqual} from './storyboard-native-match.js';

export const SHOT_CARD_PREPARE_BYTES=262144;
export const ShotCardPrepareCommandSchema=ShotCardContextQuerySchema.extend({applicationId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),contextDigest:DirectorPlanHashSchema,selections:ShotCardSelectionsSchema})
  .refine(value=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=SHOT_CARD_PREPARE_BYTES,{message:'Complete shot card selection command exceeds budget'});
export type ShotCardPrepareCommand=z.infer<typeof ShotCardPrepareCommandSchema>;
function fail(code:ShotCardSelectionError['code'],context:string):never{throw new ShotCardSelectionError(code,context);}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
/** Only the owned method fields change. Installed new card sources are resolved separately by the actual host. */
export function prepareNativeShotCardChange(input:{head:unknown;context:ShotCardContext;command:unknown;changeId:string;operationId:string;authorId:string}){
  const base=StoryboardPackageV09.safeParse(input.head),context=ShotCardContextSchema.safeParse(input.context),command=ShotCardPrepareCommandSchema.safeParse(input.command),ids=z.strictObject({changeId:StableId,operationId:StableId,authorId:StableId}).safeParse({changeId:input.changeId,operationId:input.operationId,authorId:input.authorId});if(!base.success||!context.success||!command.success||!ids.success)fail('INVALID_INPUT','complete native shot card preparation');
  const head=base.data,c=command.data,source=context.data,envelope=ids.data;if(head.revision.status!=='adopted'||head.project.id!==c.expectedProjectId||head.package_id!==source.source.packageId||head.revision.number!==c.expectedSnapshotRevision||source.digest!==c.contextDigest||!shotCardContextMatches(c,source))fail('CONFLICT','original shot card context and native baseline');if(!validateAnchorNativePackage(head).valid)fail('INVALID_GRAPH','native shot card base');
  const shot=head.shots.find(row=>row.id===c.shot.id);if(!shot)fail('NOT_FOUND','actual shot card target');if(!jsonEqual(shot,source.shot))fail('CONFLICT','whole original shot card target');if(jsonEqual(shot.method_card_selections??[],c.selections))fail('CONFLICT','shot card choices and reasons are unchanged');
  if(shot.version>=Number.MAX_SAFE_INTEGER||head.revision.number>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','shot card version increment');const set=shotCardSelectionFields(shot,c.selections),next=NativeShotSchema.parse({...shot,...set,version:shot.version+1});if(new TextEncoder().encode(JSON.stringify(next)).byteLength>SHOT_BLOCKING_SHOT_BYTES)fail('INPUT_LIMIT','complete proposed shot with selected cards');
  const occupied=new Set([head.package_id,head.project.id]);for(const rows of Object.values(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);for(const plan of head.blocking_plans??[])for(const camera of plan.layout.cameras)occupied.add(camera.id);
  if(envelope.changeId===envelope.operationId||occupied.has(envelope.changeId)||occupied.has(envelope.operationId))fail('CONFLICT','shot card operation identities');
  const preview=structuredClone(head);preview.shots=preview.shots.map(row=>row.id===shot.id?next:row);preview.revision={number:head.revision.number+1,status:'candidate',note:envelope.changeId};if(!validateAnchorNativePackage(preview).valid)fail('INVALID_GRAPH','complete proposed shot card graph');
  const request=ChangeSetV09.parse({schema_version:head.schema_version,id:envelope.changeId,base_revision:head.revision.number,author:{kind:'user',id:envelope.authorId},status:'candidate',base_revisions:source.source.readSet,ops:[{op:'update',op_id:envelope.operationId,collection:'shots',target:shot.id,set}]}),result={request,preview,meaning:'shot_card_candidate_only' as const};freeze(result);return result;
}
