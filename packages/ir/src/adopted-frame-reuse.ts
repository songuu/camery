import {z} from 'zod';
import {AssetReference,Keyframe,RevisionRef,StableId} from './legacy/v05-schema.js';
import {ChangeSetV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {AdoptedFrameMediaCommandSchema,AdoptedFrameMediaReceiptSchema,resolveAdoptedFrameBinding,type AdoptedFrameMediaCommand} from './adopted-frame-media.js';
import {KeyframeTargetSchema,KeyframeTargetTextSchema} from './keyframe-target.js';
import {WorkbenchDraftKeySchema,WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {jsonEqual} from './storyboard-native-match.js';

export const ADOPTED_FRAME_REUSE_COMMAND_BYTES=16384,ADOPTED_FRAME_REUSE_EVIDENCE_BYTES=32768,ADOPTED_FRAME_REUSE_CONTEXT_BYTES=262144;
export const AdoptedFrameReuseQuerySchema=z.strictObject({source:AdoptedFrameMediaCommandSchema,targetShot:RevisionRef});
export const AdoptedFrameReuseCommandSchema=AdoptedFrameReuseQuerySchema.extend({applicationId:WorkbenchDraftKeySchema,referenceId:StableId,controls:KeyframeTargetTextSchema,mustNotControl:KeyframeTargetTextSchema,panel:KeyframeTargetSchema});
export type AdoptedFrameReuseCommand=z.infer<typeof AdoptedFrameReuseCommandSchema>;
export const AdoptedFrameReuseContextSchema=z.strictObject({contractVersion:z.literal(1),ownerScope:WorkbenchDraftOwnerSchema,target:WorkbenchDraftTargetSchema,query:AdoptedFrameReuseQuerySchema,panels:z.array(Keyframe).max(128),meaning:z.literal('adopted_frame_reuse_context_only'),digest:WorkbenchDraftHashSchema});
export type AdoptedFrameReuseContext=z.infer<typeof AdoptedFrameReuseContextSchema>;
export const AdoptedFrameReuseEvidenceSchema=z.strictObject({contractVersion:z.literal(1),command:AdoptedFrameReuseCommandSchema,observation:AdoptedFrameMediaReceiptSchema});
export type AdoptedFrameReuseEvidence=z.infer<typeof AdoptedFrameReuseEvidenceSchema>;
export const AdoptedFrameReuseIdentitiesSchema=z.strictObject({changeId:StableId,referenceOperationId:StableId,panelOperationId:StableId});
export type AdoptedFrameReuseIdentities=z.infer<typeof AdoptedFrameReuseIdentitiesSchema>;
export class AdoptedFrameReuseError extends Error{override readonly name='AdoptedFrameReuseError';constructor(readonly context:string){super('CONFLICT: adopted frame reuse '+context);}}
function fail(context:string):never{throw new AdoptedFrameReuseError(context);}

/** Reuse the existing actual Asset, with a new target-specific reference and one complete panel change. */
export function prepareAdoptedFrameReuse(input:{head:unknown;command:AdoptedFrameReuseCommand;observation:z.infer<typeof AdoptedFrameMediaReceiptSchema>;identities:AdoptedFrameReuseIdentities;authorId:string}){
  const c=AdoptedFrameReuseCommandSchema.parse(input.command),source=resolveAdoptedFrameBinding(input.head,c.source),head=source.head,observation=AdoptedFrameMediaReceiptSchema.parse(input.observation),ids=AdoptedFrameReuseIdentitiesSchema.parse(input.identities),authorId=StableId.parse(input.authorId),shot=head.shots.find(row=>row.id===c.targetShot.id);
  if(!validateAnchorNativePackage(head).valid||head.revision.number>=Number.MAX_SAFE_INTEGER||!shot||shot.version!==c.targetShot.version||!jsonEqual(observation.command,c.source)||observation.target.projectId!==head.project.id||observation.image.mime!==c.source.mime)fail('original adopted source, actual observation and exact target shot');
  const occupied=new Set([head.package_id,head.project.id]);for(const rows of Object.values(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string')occupied.add(row.id);for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);for(const plan of head.blocking_plans??[])for(const camera of plan.layout.cameras)occupied.add(camera.id);for(const row of [...head.shot_lineage,...(head.shot_take_lineage??[])])for(const id of [...row.from_ids,...row.to_ids])occupied.add(id);
  const fresh=[c.referenceId,...Object.values(ids),...(c.panel.kind==='create'?[c.panel.value.id]:[])];if(new Set(fresh).size!==fresh.length||fresh.some(id=>occupied.has(id)))fail('fresh reference, operation and panel identities');
  const readSet=new Map<string,z.infer<typeof RevisionRef>>();for(const row of [source.shot,source.panel,source.reference,source.asset,shot])readSet.set(row.id,{id:row.id,version:row.version});
  const reference=AssetReference.parse({id:c.referenceId,version:1,mode:'actual',asset_id:source.asset.id,purpose:'keyframe',controls:c.controls,must_not_control:c.mustNotControl});let panel:z.infer<typeof Keyframe>,operation:z.infer<typeof ChangeSetV09>['ops'][number];
  if(c.panel.kind==='create'){panel=Keyframe.parse({...c.panel.value,version:1,shot_id:shot.id,candidate_asset_ref_ids:[reference.id],adopted_asset_ref_id:reference.id});operation={op:'add',op_id:ids.panelOperationId,collection:'panels',value:panel};}
  else{const pin=c.panel.pin,before=head.panels.find(row=>row.id===pin.id);if(!before||before.id===source.panel.id||before.version!==pin.version||before.version>=Number.MAX_SAFE_INTEGER||before.shot_id!==shot.id)fail('another exact target panel');readSet.set(before.id,pin);for(const id of [...before.candidate_asset_ref_ids,...(before.adopted_asset_ref_id?[before.adopted_asset_ref_id]:[])]){const ref=head.asset_references.find(row=>row.id===id),asset=ref&&head.assets.find(row=>row.id===ref.asset_id);if(!ref||!asset)fail('complete original target references');readSet.set(ref.id,{id:ref.id,version:ref.version});readSet.set(asset.id,{id:asset.id,version:asset.version});}panel=Keyframe.parse({...before,candidate_asset_ref_ids:[...before.candidate_asset_ref_ids,reference.id],adopted_asset_ref_id:reference.id});operation={op:'replace',op_id:ids.panelOperationId,collection:'panels',target:before.id,value:panel};}
  const preview=structuredClone(head);preview.asset_references.push(reference);preview.panels=c.panel.kind==='create'?[...preview.panels,panel]:preview.panels.map(row=>row.id===panel.id?{...panel,version:panel.version+1}:row);preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};if(!validateAnchorNativePackage(preview).valid)fail('complete reuse preview graph');
  return ChangeSetV09.parse({schema_version:'0.9.0-draft',id:ids.changeId,author:{kind:'user',id:authorId},base_revision:head.revision.number,base_revisions:[...readSet.values()].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),status:'candidate',ops:[{op:'add',op_id:ids.referenceOperationId,collection:'asset_references',value:reference},operation]});
}
export function adoptedFrameReuseExpectation(source:AdoptedFrameMediaCommand){return {expectedProjectId:source.expectedProjectId,expectedSnapshotRevision:source.expectedSnapshotRevision,expectedWriteVersion:source.expectedWriteVersion};}
