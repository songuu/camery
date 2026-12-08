import {z} from 'zod';
import {Asset,StableId} from './legacy/v05-schema.js';
import {StoryboardPackageV09,ChangeSetV09} from './anchor-native-schema.js';
import {VoiceCastingPreparationSchema,type VoiceCastingPreparation} from './voice-casting.js';
import {VoiceCastingMaterializationReceiptSchema,type VoiceCastingMaterializationReceipt} from './voice-casting-materialization.js';
import {VoiceCastingSelectionCommandSchema,type VoiceCastingSelectionCommand} from './voice-casting-selection.js';
import {validatePackage} from './validate.js';
import {AnchorNativePreparationError} from './anchor-native-prepare.js';

export const VoiceCastingSelectionIdentitiesSchema=z.strictObject({changeId:StableId,assetOperationId:StableId,targetOperationId:StableId,lockOperationId:StableId});
export type VoiceCastingSelectionIdentities=z.infer<typeof VoiceCastingSelectionIdentitiesSchema>;
const Envelope=VoiceCastingSelectionIdentitiesSchema.extend({authorId:StableId});
function fail(code:AnchorNativePreparationError['code'],detail:string):never{throw new AnchorNativePreparationError(code,'voice casting selection '+detail);}
function parsed<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{const result=schema.safeParse(input);if(!result.success)fail('INVALID_INPUT','complete trusted preparation input');return result.data;}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function freeze(value:unknown):void{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}

/** Pure indivisible Asset + exact voice root/view replacement + audio-field lock. No file I/O or adoption. */
export function prepareNativeVoiceCastingSelection(input:{head:unknown;preparation:VoiceCastingPreparation;materialization:VoiceCastingMaterializationReceipt;command:VoiceCastingSelectionCommand;identities:VoiceCastingSelectionIdentities;authorId:string}){
  const head=parsed(StoryboardPackageV09,input.head),p=parsed(VoiceCastingPreparationSchema,input.preparation),material=parsed(VoiceCastingMaterializationReceiptSchema,input.materialization),command=parsed(VoiceCastingSelectionCommandSchema,input.command),ids=parsed(Envelope,{...input.identities,authorId:input.authorId}),ref=command.materialization.reference;
  if(head.revision.status!=='adopted'||head.project.id!==command.expectedProjectId||head.project.id!==ref.nativeProjectId||head.revision.number!==command.expectedSnapshotRevision||ids.authorId!==p.authorId||ids.authorId!==ref.authorId||p.tenantId!==ref.tenantId||p.projectKey!==ref.projectKey||p.subjectId!==ref.subjectId||p.source.nativeTenantId!==ref.nativeTenantId||p.source.projectId!==ref.nativeProjectId||p.preparationId!==ref.preparationId||p.digest!==ref.preparationDigest)fail('CONFLICT','original owner and candidate baseline');
  const candidate=p.candidates.find(row=>row.id===command.materialization.candidateId),audio=material.audio;if(!candidate||!same(material.command,command.materialization)||audio.sampleRate!==p.audio.sampleRate||audio.channels!==p.audio.channels||audio.sampleFrames>p.audio.maximumSeconds*audio.sampleRate||audio.peakMagnitude===0)fail('CONFLICT','complete original selected WAV and audio specification');
  const occupied=new Set<string>([head.package_id,head.project.id]),versions=new Map<string,number>();for(const values of Object.values(head))if(Array.isArray(values))for(const row of values)if(row&&typeof row==='object'&&'id'in row&&typeof row.id==='string'){occupied.add(row.id);if('version'in row&&typeof row.version==='number')versions.set(row.id,row.version);}for(const location of head.locations)for(const spot of location.spots)occupied.add(spot.id);
  const fresh=[command.materialization.assetId,command.lockId,ids.changeId,ids.assetOperationId,ids.targetOperationId,ids.lockOperationId];if(new Set(fresh).size!==fresh.length||fresh.some(id=>occupied.has(id)))fail('CONFLICT','distinct fresh native identities');
  const readSet=new Map<string,{id:string;version:number}>();for(const pin of p.source.readSet){if(versions.get(pin.id)!==pin.version)fail('STALE_SOURCE','original generation dependency changed');readSet.set(pin.id,pin);}
  const target=p.context.target,rows=target.kind==='root'?head.anchors:head.anchor_views,before=rows.find(row=>row.id===target.id),root=head.anchors.find(row=>row.id===p.source.root.id);
  if(!before||before.version!==target.version||!root||root.kind!=='voice'||root.production?.kind!=='voice'||root.version!==p.source.root.version||!same(root,p.context.voiceRoot)||target.kind==='root'&&!same(before,root)||target.kind==='view'&&!same(before,p.context.voiceView))fail('STALE_SOURCE','complete original voice root and target version');
  if(head.locks.some(lock=>lock.target===target.id&&(lock.fields.length===0||lock.fields.some(field=>field==='asset'||field.startsWith('asset.')))))fail('CONFLICT','existing audio lock requires its own explicit unlock');
  if(before.version>=Number.MAX_SAFE_INTEGER||head.revision.number>=Number.MAX_SAFE_INTEGER)fail('INPUT_LIMIT','native version limit');readSet.set(before.id,{id:before.id,version:before.version});
  if(target.kind==='view'){
    const view=head.anchor_views.find(row=>row.id===target.id)!,lock=p.source.rootLock&&head.locks.find(row=>row.id===p.source.rootLock!.id);if(view.root.id!==root.id||view.root.version!==root.version||!root.asset||root.asset.mediaType!=='audio'||!lock||lock.version!==p.source.rootLock!.version||lock.target!==root.id||!(lock.fields.length===0||lock.fields.includes('asset')))fail('STALE_SOURCE','original root identity audio and lock');readSet.set(root.id,{id:root.id,version:root.version});readSet.set(lock.id,{id:lock.id,version:lock.version});
  }
  const asset=parsed(Asset,{id:command.materialization.assetId,version:1,media_type:'audio',origin:'generated',description:`声音试镜候选 ${candidate.index+1} · 原准备 ${p.preparationId}`,consent_ref:null,status:'ready',file:material.file}),assetPin={assetId:asset.id,assetVersion:1,mediaType:'audio' as const,sha256:material.file.sha256},replacement={...before,asset:assetPin},preview=structuredClone(head);preview.assets.push(asset);
  if(target.kind==='root')preview.anchors=preview.anchors.map(row=>row.id===before.id?{...row,asset:assetPin,version:row.version+1}:row);else preview.anchor_views=preview.anchor_views.map(row=>row.id===before.id?{...row,asset:assetPin,version:row.version+1}:row);
  preview.locks.push({id:command.lockId,version:1,target:before.id,fields:['asset'],owner_id:ids.authorId,reason:command.lockReason});preview.revision={number:head.revision.number+1,status:'candidate',note:ids.changeId};
  if(!validatePackage(preview).valid)fail('INVALID_GRAPH','complete proposed native voice candidate');
  const request=parsed(ChangeSetV09,{schema_version:'0.9.0-draft',id:ids.changeId,base_revision:head.revision.number,author:{kind:'user',id:ids.authorId},status:'candidate',base_revisions:[...readSet.values()],ops:[{op:'add',op_id:ids.assetOperationId,collection:'assets',value:asset},{op:'replace',op_id:ids.targetOperationId,collection:target.kind==='root'?'anchors':'anchor_views',target:before.id,value:replacement},{op:'lock',op_id:ids.lockOperationId,lock_id:command.lockId,target:before.id,fields:['asset'],reason:command.lockReason}]});
  const result={request,preview,meaning:'原归档音频的 Asset／声音根或派生／音频锁完整候选；尚未提交或采用，采用前仍须实际文件和原来源证据。'};freeze(result);return result;
}
