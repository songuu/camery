import {z} from 'zod';
import {Asset,AssetReference,Keyframe,StableId,RevisionRef} from './legacy/v05-schema.js';
import {StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {validateAnchorNativePackage} from './anchor-native-validate.js';
import {WorkbenchExpectationSchema} from './workbench.js';
import {WorkbenchDraftKeySchema as Key,WorkbenchDraftHashSchema as Hash} from './workbench-author-types.js';
import {GenerationSelectionSchema,GenerationArchiveSchema} from './generation-media.js';
import {jsonEqual} from './storyboard-native-match.js';
import {KeyframeTargetSchema} from './keyframe-target.js';

export const GENERATION_PUBLICATION_COMMAND_BYTES=16384,GENERATION_PUBLICATION_EVIDENCE_BYTES=65536;
/** Explicit author command; publication proposes one complete asset/reference/panel bundle for human review. */
export const GenerationPublicationCommandSchema=WorkbenchExpectationSchema.extend({applicationId:Key,expectedProjectId:StableId,selectionKey:Key,selectionDigest:Hash,generationId:StableId,candidateId:StableId,archiveDigest:Hash,assetId:StableId,assetReferenceId:StableId,panel:KeyframeTargetSchema});
export type GenerationPublicationCommand=z.infer<typeof GenerationPublicationCommandSchema>;
export const GenerationPublicationQuerySchema=GenerationPublicationCommandSchema.pick({selectionKey:true,selectionDigest:true});
export const GenerationPublicationContextSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationSelectionSchema.shape.scope,target:GenerationSelectionSchema.shape.target,selection:GenerationSelectionSchema,expectedSnapshotRevision:WorkbenchExpectationSchema.shape.expectedSnapshotRevision,expectedWriteVersion:WorkbenchExpectationSchema.shape.expectedWriteVersion,panels:z.array(Keyframe).max(128),meaning:z.literal('generation_publication_context_only'),digest:Hash});
export type GenerationPublicationContext=z.infer<typeof GenerationPublicationContextSchema>;
export const GenerationFileReceiptSchema=z.strictObject({contractVersion:z.literal(1),selectionDigest:Hash,archiveDigest:Hash,assetId:StableId,storageConfigurationDigest:Hash,file:z.strictObject({path:z.string().regex(/^camery-generation\/[a-f0-9]{2}\/[a-f0-9]{64}\.(png|jpg|webp)$(?![\s\S])/),sha256:Hash,mime_type:GenerationArchiveSchema.shape.image.shape.mime}),bytes:GenerationArchiveSchema.shape.bytes,image:GenerationArchiveSchema.shape.image,meaning:z.literal('observed_project_file_only'),digest:Hash});
export type GenerationFileReceipt=z.infer<typeof GenerationFileReceiptSchema>;
export const GenerationPublicationEvidenceSchema=z.strictObject({contractVersion:z.literal(1),command:GenerationPublicationCommandSchema,selection:GenerationSelectionSchema,materialization:GenerationFileReceiptSchema,basePackageDigest:Hash});
export type GenerationPublicationEvidence=z.infer<typeof GenerationPublicationEvidenceSchema>;
export const GenerationPublicationIdentitiesSchema=z.strictObject({changeId:StableId,assetOperationId:StableId,referenceOperationId:StableId,panelOperationId:StableId});
export type GenerationPublicationIdentities=z.infer<typeof GenerationPublicationIdentitiesSchema>;
export class GenerationPublicationError extends Error{override readonly name='GenerationPublicationError';constructor(readonly context:string){super('CONFLICT: generation publication '+context);}}
function fail(context:string):never{throw new GenerationPublicationError(context);}

/** Pure compiler. The host supplies the actual archived choice, complete original source pins and observed project file. */
export function prepareGenerationPublication(input:{head:unknown;command:GenerationPublicationCommand;selection:z.infer<typeof GenerationSelectionSchema>;archive:z.infer<typeof GenerationArchiveSchema>;materialization:GenerationFileReceipt;sourcePins:z.infer<typeof RevisionRef>[];identities:GenerationPublicationIdentities;authorId:string}){
  const head=StoryboardPackageV09.parse(input.head),c=GenerationPublicationCommandSchema.parse(input.command),selection=GenerationSelectionSchema.parse(input.selection),a=GenerationArchiveSchema.parse(input.archive),file=GenerationFileReceiptSchema.parse(input.materialization),ids=GenerationPublicationIdentitiesSchema.parse(input.identities),authorId=StableId.parse(input.authorId);
  if(head.revision.status!=='adopted'||head.project.id!==c.expectedProjectId||head.revision.number!==c.expectedSnapshotRevision||head.revision.number>=Number.MAX_SAFE_INTEGER||!validateAnchorNativePackage(head).valid)fail('actual adopted baseline');
  if(c.selectionKey!==selection.requestKey||c.selectionDigest!==selection.digest||c.generationId!==a.generationId||c.candidateId!==a.candidateId||c.archiveDigest!==a.digest||!jsonEqual(selection.command,{...selection.command,generationId:c.generationId,candidateId:c.candidateId,archiveDigest:c.archiveDigest})||!jsonEqual(selection.scope,a.scope)||!jsonEqual(selection.target,a.target)||!jsonEqual(selection.shot,a.shot)||selection.contextDigest!==a.contextDigest||a.specification!=='matched'||file.selectionDigest!==selection.digest||file.archiveDigest!==a.digest||file.assetId!==c.assetId||file.file.sha256!==a.sha256||file.file.mime_type!==a.image.mime||file.bytes!==a.bytes||!jsonEqual(file.image,a.image))fail('complete original choice and file');
  const occupied=new Set([head.package_id,head.project.id]),versions=new Map<string,number>();
  for(const rows of Object.values(head))if(Array.isArray(rows))for(const row of rows)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string'){occupied.add(row.id);if('version'in row&&typeof row.version==='number')versions.set(row.id,row.version);}
  for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);
  for(const plan of head.blocking_plans??[])for(const camera of plan.layout.cameras)occupied.add(camera.id);
  for(const row of [...head.shot_lineage,...(head.shot_take_lineage??[])])for(const id of [...row.from_ids,...row.to_ids])occupied.add(id);
  const fresh=[c.assetId,c.assetReferenceId,...Object.values(ids),...(c.panel.kind==='create'?[c.panel.value.id]:[])];if(new Set(fresh).size!==fresh.length||fresh.some(id=>occupied.has(id)))fail('fresh native identities');
  const readSet=new Map<string,z.infer<typeof RevisionRef>>();for(const pin of z.array(RevisionRef).min(1).max(1820).parse(input.sourcePins)){if(versions.get(pin.id)!==pin.version)fail('original generation dependency changed');readSet.set(pin.id,pin);}
  const shot=head.shots.find(row=>row.id===a.shot.id);if(!shot||shot.version!==a.shot.version)fail('original shot version');readSet.set(shot.id,a.shot);
  const asset=Asset.parse({id:c.assetId,version:1,description:`生成候选 ${a.index+1} · ${a.generationId}`,media_type:'image',origin:'generated',consent_ref:null,status:'ready',file:file.file});
  const reference=AssetReference.parse({id:c.assetReferenceId,version:1,mode:'actual',asset_id:asset.id,purpose:'keyframe',controls:`镜头 ${shot.id} 的作者挑选关键帧`,must_not_control:'不改变镜头、站位、机位、剧情或其他关键帧。'});
  let panel:z.infer<typeof Keyframe>,op:z.infer<typeof ChangeSetV09>['ops'][number];
  if(c.panel.kind==='create'){
    panel=Keyframe.parse({...c.panel.value,version:1,shot_id:shot.id,candidate_asset_ref_ids:[reference.id],adopted_asset_ref_id:reference.id});
    op={op:'add',op_id:ids.panelOperationId,collection:'panels',value:panel};
  }else{
    const pin=c.panel.pin,before=head.panels.find(row=>row.id===pin.id);if(!before||before.version!==pin.version||before.shot_id!==shot.id||before.version>=Number.MAX_SAFE_INTEGER)fail('original target panel');
    readSet.set(before.id,pin);for(const id of [...before.candidate_asset_ref_ids,...(before.adopted_asset_ref_id?[before.adopted_asset_ref_id]:[])]){const ref=head.asset_references.find(row=>row.id===id),asset=ref&&head.assets.find(row=>row.id===ref.asset_id);if(!ref||!asset)fail('original panel references');readSet.set(ref.id,{id:ref.id,version:ref.version});readSet.set(asset.id,{id:asset.id,version:asset.version});}
    panel=Keyframe.parse({...before,candidate_asset_ref_ids:[...before.candidate_asset_ref_ids,reference.id],adopted_asset_ref_id:reference.id});op={op:'replace',op_id:ids.panelOperationId,collection:'panels',target:before.id,value:panel};
  }
  const preview=structuredClone(head);preview.assets.push(asset);preview.asset_references.push(reference);preview.panels=c.panel.kind==='create'?[...preview.panels,panel]:preview.panels.map(row=>row.id===panel.id?{...panel,version:panel.version+1}:row);preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};
  if(!validateAnchorNativePackage(preview).valid)fail('complete proposed asset/reference/panel graph');
  return ChangeSetV09.parse({schema_version:'0.9.0-draft',id:ids.changeId,author:{kind:'user',id:authorId},base_revision:head.revision.number,base_revisions:[...readSet.values()].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),status:'candidate',ops:[{op:'add',op_id:ids.assetOperationId,collection:'assets',value:asset},{op:'add',op_id:ids.referenceOperationId,collection:'asset_references',value:reference},op]});
}
