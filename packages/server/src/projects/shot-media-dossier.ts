import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {ShotMediaQuerySchema,ShotMediaDossierSchema,SHOT_MEDIA_QUERY_BYTES,SHOT_MEDIA_DOSSIER_BYTES,shotMediaDossierMatches,shotMediaImageCommand,shotMediaTakeIssues,shotMediaTakeGroup,type ShotMediaDossier} from '@camery/ir/shot-media-dossier';
import type {StoredVersionState} from '@camery/versioning/node';
import type {WorkbenchDraftOwnerSchema,WorkbenchDraftTargetSchema} from '@camery/ir/workbench-author-types';
import type {z} from 'zod';
import {captureProjectCommand,projectCommandDigest} from './project-command-data.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {resolveNativeMediaSources,nativeMediaPinKey as key} from './native-media-sources.js';

/** Current native declarations and retained pinned source bodies only. No file, provider, write or generation-ledger read. */
export function collectShotMediaDossier(stored:StoredVersionState,ownerScope:z.infer<typeof WorkbenchDraftOwnerSchema>,target:z.infer<typeof WorkbenchDraftTargetSchema>,input:unknown):ShotMediaDossier{
  const query=captureProjectCommand(ShotMediaQuerySchema,input,'shot media source query',SHOT_MEDIA_QUERY_BYTES),head=captureProjectCommand(StoryboardPackageV09,stored.state.head,'shot media adopted source',67108864),shot=head.shots.find(row=>row.id===query.shotId);
  if(head.revision.status!=='adopted'||head.project.id!==target.projectId||target.projectId!==query.expectedProjectId||head.revision.number!==query.expectedSnapshotRevision||stored.writeVersion!==query.expectedWriteVersion)throw new ProjectApplicationError('CONFLICT','shot media exact adopted source');if(!shot)throw new ProjectApplicationError('NOT_FOUND','current native shot');
  const panels=head.panels.filter(row=>row.shot_id===shot.id),takes=head.shot_takes.filter(row=>row.shot_id===shot.id);if(panels.length>128||takes.length>512)throw new ProjectApplicationError('INPUT_LIMIT','complete selected shot panels and takes');
  const publicAsset=(asset:typeof head.assets[number])=>{if(asset.status!=='ready')return asset;const {path:_path,...file}=asset.file;return {...asset,file};};
  const refs=new Map(head.asset_references.map(row=>[row.id,row])),assets=new Map(head.assets.map(row=>[row.id,row]));
  function reference(id:string){const reference=refs.get(id),asset=reference&&assets.get(reference.asset_id);if(!reference||!asset)throw new ProjectApplicationError('STORAGE_FAILED','shot media complete current reference');return {reference,asset:publicAsset(asset)};}
  const source={projectId:head.project.id,packageId:head.package_id,snapshotRevision:head.revision.number,writeVersion:stored.writeVersion,packageDigest:projectCommandDigest(head,67108864,'shot media complete source digest')};
  const frameRows=panels.toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(panel=>{const references=[...new Set([...panel.candidate_asset_ref_ids,...(panel.adopted_asset_ref_id?[panel.adopted_asset_ref_id]:[])])].map(reference);if(references.length>512)throw new ProjectApplicationError('INPUT_LIMIT','complete selected panel references');const row={panel,references,image:null};return {...row,image:shotMediaImageCommand(source,shot,row)};});
  const segmentPins=new Set(takes.map(row=>key(row.segment_revision_id))),assetPins=new Set(takes.flatMap(row=>row.media_asset_id?[key(row.media_asset_id)]:[])),resolved=resolveNativeMediaSources(stored,head,segmentPins,assetPins,false);
  const groupKey=shotMediaTakeGroup,groups=new Map<string,{total:number;adopted:number;candidate:number;rejected:number;shots:Set<string>}>(),wanted=new Set(takes.map(groupKey));
  for(const take of head.shot_takes){const k=groupKey(take);if(!wanted.has(k))continue;const group=groups.get(k)??{total:0,adopted:0,candidate:0,rejected:0,shots:new Set<string>()};group.total++;group[take.status]++;group.shots.add(take.shot_id);groups.set(k,group);}
  const takeRows=takes.toSorted((a,b)=>a.timeline_offset-b.timeline_offset||(a.id<b.id?-1:a.id>b.id?1:0)).map(take=>{
    const segment=resolved.segments.get(key(take.segment_revision_id)),asset=take.media_asset_id?resolved.assets.get(key(take.media_asset_id)):null,currentSegment=head.segments.find(row=>row.id===take.segment_revision_id.id),currentAsset=take.media_asset_id?assets.get(take.media_asset_id.id):null,group=groups.get(groupKey(take))!;
    const issues=shotMediaTakeIssues(take,shot,segment??null,asset?publicAsset(asset):null);
    return {take,segment:{pin:take.segment_revision_id,currentVersion:currentSegment?.version??null,origin:!segment?'unresolved' as const:currentSegment?.version===segment.version?'snapshot' as const:'retained' as const,value:segment??null},asset:take.media_asset_id?{pin:take.media_asset_id,currentVersion:currentAsset?.version??null,origin:!asset?'unresolved' as const:currentAsset?.version===asset.version?'snapshot' as const:'retained' as const,value:asset?publicAsset(asset):null}:null,issues,sharedUses:{total:group.total,adopted:group.adopted,candidate:group.candidate,rejected:group.rejected,distinctShots:group.shots.size}};
  });
  const body={contractVersion:1,ownerScope,target,query,source,shot,panels:frameRows,shotReferences:[...new Set(shot.asset_ref_ids)].map(reference),takes:takeRows,coverage:'current_shot_declarations_and_exact_take_sources',mediaProof:'not_loaded',generationProvenance:'not_inferred',meaning:'adopted_shot_media_dossier_read_only'},page=captureProjectCommand(ShotMediaDossierSchema,{...body,digest:projectCommandDigest(body,SHOT_MEDIA_DOSSIER_BYTES)},'complete selected shot media dossier',SHOT_MEDIA_DOSSIER_BYTES-8192);
  if(!shotMediaDossierMatches(page))throw new ProjectApplicationError('STORAGE_FAILED','shot media dossier declaration binding');return page;
}
