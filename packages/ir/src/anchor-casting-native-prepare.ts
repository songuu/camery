import {z} from 'zod';
import {Asset,AssetReference,StableId} from './legacy/v05-schema.js';
import {StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {AnchorCastingPreparationSchema,type AnchorCastingPreparation} from './anchor-casting.js';
import {CastingMaterializationReceiptSchema,type CastingMaterializationReceipt} from './anchor-casting-materialization.js';
import {CastingSelectionCommandSchema,type CastingSelectionCommand} from './anchor-casting-selection.js';
import {validatePackage} from './validate.js';
import {AnchorNativePreparationError} from './anchor-native-prepare.js';

export const CastingSelectionIdentitiesSchema=z.strictObject({changeId:StableId,assetOperationId:StableId,targetOperationId:StableId,lockOperationId:StableId,appearanceReferenceOperationId:StableId.optional(),appearanceOperationId:StableId.optional()});
export type CastingSelectionIdentities=z.infer<typeof CastingSelectionIdentitiesSchema>;
const Envelope=CastingSelectionIdentitiesSchema.extend({authorId:StableId});
function fail(code:AnchorNativePreparationError['code'],detail:string):never{throw new AnchorNativePreparationError(code,'casting selection '+detail);}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function parsed<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{const result=schema.safeParse(input);if(!result.success)fail('INVALID_INPUT','trusted preparation input');return result.data;}
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}

/** Pure candidate compilation from trusted original records and an actually observed project file. No I/O or adoption. */
export function prepareNativeCastingSelection(input:{head:unknown;preparation:AnchorCastingPreparation;materialization:CastingMaterializationReceipt;command:CastingSelectionCommand;identities:CastingSelectionIdentities;authorId:string}){
  const head=parsed(StoryboardPackageV09,input.head),p=parsed(AnchorCastingPreparationSchema,input.preparation),material=parsed(CastingMaterializationReceiptSchema,input.materialization),command=parsed(CastingSelectionCommandSchema,input.command),ids=parsed(Envelope,{...input.identities,authorId:input.authorId}),ref=command.materialization.reference;
  if(head.revision.status!=='adopted'||head.project.id!==command.expectedProjectId||head.project.id!==ref.nativeProjectId||head.revision.number!==command.expectedSnapshotRevision||ids.authorId!==p.authorId||ids.authorId!==ref.authorId||p.tenantId!==ref.tenantId||p.projectKey!==ref.projectKey||p.subjectId!==ref.subjectId||p.source.nativeTenantId!==ref.nativeTenantId||p.source.projectId!==ref.nativeProjectId||p.preparationId!==ref.preparationId||p.digest!==ref.preparationDigest)fail('CONFLICT','original owner and candidate baseline');
  const candidate=p.candidates.find(row=>row.id===command.materialization.candidateId);
  if(!candidate||!same(material.command,command.materialization)||material.image.width!==p.resolution.width||material.image.height!==p.resolution.height||material.file.mime_type!==material.image.mime||material.file.sha256.length!==64)fail('CONFLICT','original selected file and dimensions');
  const expectedExtension=material.image.mime==='image/png'?'png':material.image.mime==='image/jpeg'?'jpg':'webp';if(material.file.path!==`camery-casting/${material.file.sha256.slice(0,2)}/${material.file.sha256}.${expectedExtension}`)fail('CONFLICT','content-addressed selected file');
  const occupied=new Set<string>([head.package_id,head.project.id]),versions=new Map<string,number>();
  for(const values of Object.values(head))if(Array.isArray(values))for(const row of values)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string'){occupied.add(row.id);if('version'in row&&typeof row.version==='number')versions.set(row.id,row.version);}
  for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);
  const appearance=p.source.appearance;
  if(!!appearance!==(command.appearanceReferenceId!==undefined)||!!appearance!==(ids.appearanceReferenceOperationId!==undefined)||!!appearance!==(ids.appearanceOperationId!==undefined))fail('CONFLICT','complete appearance reference identities');
  const fresh=[command.materialization.assetId,command.lockId,ids.changeId,ids.assetOperationId,ids.targetOperationId,ids.lockOperationId,...(appearance?[command.appearanceReferenceId!,ids.appearanceReferenceOperationId!,ids.appearanceOperationId!]:[])];if(new Set(fresh).size!==fresh.length||fresh.some(id=>occupied.has(id)))fail('CONFLICT','fresh native identities');
  const readSet=new Map<string,{id:string;version:number}>();for(const pin of p.source.readSet){if(versions.get(pin.id)!==pin.version)fail('STALE_SOURCE','original generation dependency changed');readSet.set(pin.id,pin);}
  const target=p.source.target,rows=target.kind==='root'?head.anchors:head.anchor_views,before=rows.find(row=>row.id===target.id);if(!before||before.version!==target.version)fail('STALE_SOURCE','original selected target');
  if(head.locks.some(lock=>lock.target===target.id&&(lock.fields.length===0||lock.fields.some(field=>field==='asset'||field.startsWith('asset.')))))fail('CONFLICT','existing asset lock requires its own explicit unlock');
  if(before.version>=Number.MAX_SAFE_INTEGER||head.revision.number>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','native version limit');readSet.set(before.id,{id:before.id,version:before.version});
  if(target.kind==='view'){
    const view=head.anchor_views.find(row=>row.id===target.id)!,root=head.anchors.find(row=>row.id===p.source.root.id),lock=p.source.rootLock&&head.locks.find(row=>row.id===p.source.rootLock!.id);
    if(!root||root.version!==p.source.root.version||view.root.id!==root.id||view.root.version!==root.version||!lock||lock.version!==p.source.rootLock!.version||lock.target!==root.id||!(lock.fields.length===0||lock.fields.includes('asset')))fail('STALE_SOURCE','complete original root-image lock');
    readSet.set(root.id,{id:root.id,version:root.version});readSet.set(lock.id,{id:lock.id,version:lock.version});
  }
  const asset=parsed(Asset,{id:command.materialization.assetId,version:1,media_type:'image',origin:'generated',description:`试镜候选 ${candidate.index+1} · 原准备 ${p.preparationId}`,consent_ref:null,status:'ready',file:material.file}),assetPin={assetId:asset.id,assetVersion:1,mediaType:'image' as const,sha256:material.file.sha256},replacement={...before,asset:assetPin},preview=structuredClone(head);
  preview.assets.push(asset);
  if(target.kind==='root')preview.anchors=preview.anchors.map(row=>row.id===before.id?{...row,asset:assetPin,version:row.version+1}:row);else preview.anchor_views=preview.anchor_views.map(row=>row.id===before.id?{...row,asset:assetPin,version:row.version+1}:row);
  preview.locks.push({id:command.lockId,version:1,target:before.id,fields:['asset'],owner_id:ids.authorId,reason:command.lockReason});preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};
  const ops:z.infer<typeof ChangeSetV09>['ops']=[{op:'add',op_id:ids.assetOperationId,collection:'assets',value:asset},{op:'replace',op_id:ids.targetOperationId,collection:target.kind==='root'?'anchors':'anchor_views',target:before.id,value:replacement},{op:'lock',op_id:ids.lockOperationId,lock_id:command.lockId,target:before.id,fields:['asset'],reason:command.lockReason}];
  if(appearance){
    const original=head.appearances.find(row=>row.id===appearance.id),character=head.characters.find(row=>row.id===appearance.character.id),root=head.anchors.find(row=>row.id===p.source.root.id);
    if(target.kind!=='view'||root?.kind!=='character'||!original||original.version!==appearance.version||original.character_id!==appearance.character.id||original.label!==appearance.label||original.description!==appearance.description||!same(original.scene_ids,appearance.sceneIds)||!character||character.version!==appearance.character.version||character.name!==appearance.character.label)fail('STALE_SOURCE','complete original adopted appearance and character');
    if(original.version>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','appearance version limit');
    readSet.set(original.id,{id:original.id,version:original.version});readSet.set(character.id,{id:character.id,version:character.version});
    const reference=parsed(AssetReference,{id:command.appearanceReferenceId!,version:1,mode:'actual',asset_id:asset.id,purpose:'character',controls:`正式造型：${appearance.label}\n${appearance.description}`,must_not_control:'不改变角色身份、剧情事实、适用场景、动作、镜头或戏剧光线。'}),value={...original,reference_asset_ref_ids:[...original.reference_asset_ref_ids,reference.id]};
    preview.asset_references.push(reference);preview.appearances=preview.appearances.map(row=>row.id===original.id?{...value,version:row.version+1}:row);
    ops.push({op:'add',op_id:ids.appearanceReferenceOperationId!,collection:'asset_references',value:reference},{op:'replace',op_id:ids.appearanceOperationId!,collection:'appearances',target:original.id,value});
  }
  const report=validatePackage(preview);if(!report.valid)fail('INVALID_GRAPH','complete proposed native candidate');
  const request=parsed(ChangeSetV09,{schema_version:'0.9.0-draft',id:ids.changeId,base_revision:head.revision.number,author:{kind:'user',id:ids.authorId},status:'candidate',base_revisions:[...readSet.values()],ops});
  const result={request,preview,meaning:'原归档文件对应的 Asset／图片引用／锁候选；尚未提交或采用，真实文件和原来源仍须宿主在采用边界读取。'};freeze(result);return result;
}
