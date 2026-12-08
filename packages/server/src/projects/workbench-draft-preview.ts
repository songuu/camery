import {z} from 'zod';
import {compareKeys} from '@camery/timeline';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {applyShotRevisionFields} from '@camery/ir/shot-revision';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import {WorkbenchDraftPreviewPageSchema,WORKBENCH_DRAFT_PREVIEW_BYTES,type WorkbenchDraftPreviewQuery,type WorkbenchDraftShotComparison} from '@camery/ir/workbench-draft-preview';
import type {StoredVersionState} from '@camery/versioning/node';
import {historicalIds} from '@camery/versioning';
import {draftCapture,WorkbenchDraftError} from '../workbench/draft-data.js';
import {decodeReadCursor,encodeReadCursor} from './read-cursor.js';
import {assertExistingWorkbenchDraftSource} from './workbench-draft-source.js';

type Revision=StoredVersionState['state']['revisions'][number];
const key=(pin:{id:string;version:number})=>pin.id+'/'+pin.version;
/** Owned revision bodies prove the old source. This read never constructs a historical package or allocates replacement IDs. */
export function previewWorkbenchDraft(draft:WorkbenchDraft,stored:StoredVersionState,query:WorkbenchDraftPreviewQuery){
  if(draft.kind!=='content')throw new WorkbenchDraftError('INVALID_INPUT','content comparison does not accept generation drafts');
  const head=stored.state.head;
  if(draft.draftRevision!==query.expectedDraftRevision||draft.bodyDigest!==query.bodyDigest)throw new WorkbenchDraftError('DRAFT_CONFLICT','saved draft changed before comparison');
  if(head.schema_version!=='0.9.0-draft'||head.project.id!==draft.target.projectId||head.package_id!==draft.base.packageId||head.revision.number!==query.expectedSnapshotRevision||stored.writeVersion!==query.expectedWriteVersion)throw new WorkbenchDraftError('DRAFT_CONFLICT','current native comparison source changed');
  assertExistingWorkbenchDraftSource(draft,stored);
  const wanted=new Set(draft.baseRevisions.map(key)),ids=new Set(draft.baseRevisions.map(pin=>pin.id)),exact=new Map<string,Revision>(),baseline=new Map<string,Revision>();
  for(const row of stored.state.revisions){
    if(row.snapshot_revision>draft.base.snapshotRevision||!ids.has(row.object_id))continue;
    const old=baseline.get(row.object_id);if(!old||old.snapshot_revision<row.snapshot_revision)baseline.set(row.object_id,row);else if(old.snapshot_revision===row.snapshot_revision&&!jsonEqual(old,row))throw new WorkbenchDraftError('STORAGE_FAILED','contradictory baseline object history');
    if(row.value!==null&&wanted.has(key({id:row.object_id,version:row.version}))){const before=exact.get(row.object_id+'/'+row.version);if(before&&(before.collection!==row.collection||!jsonEqual(before.value,row.value)))throw new WorkbenchDraftError('STORAGE_FAILED','contradictory exact source history');exact.set(row.object_id+'/'+row.version,row);}
  }
  const current=new Map<string,{collection:string;version:number}>();
  for(const [collection,rows] of Object.entries(head))if(Array.isArray(rows))for(const value of rows)if(value&&typeof value==='object'&&'id'in value&&'version'in value&&typeof value.id==='string'&&typeof value.version==='number')current.set(value.id,{collection,version:value.version});
  const originals=new Map<string,z.infer<typeof NativeShotSchema>>();for(const [pin,row] of exact)if(row.collection==='shots'){const shot=NativeShotSchema.safeParse(row.value);if(!shot.success||key(shot.data)!==pin)throw new WorkbenchDraftError('STORAGE_FAILED','exact original comparison shot');originals.set(pin,shot.data);}
  const pins=new Map<string,{id:string;version:number}>(),add=(pin:{id:string;version:number})=>{pins.set(key(pin),pin);};
  const body=draft.body;let mergeRange:'not_applicable'|'incomplete'|'invalid'|'unavailable'|'complete'='not_applicable';
  if(body.kind==='shot_fields'){body.edits.forEach(edit=>add(edit.shot));if(body.form)add(body.form.shot);}
  else if(body.form.kind==='split')add(body.form.target);
  else{
    const form=body.form;add(form.start);if(form.end)add(form.end);if(form.template)add(form.template);mergeRange='incomplete';
    // A missing pin has no trustworthy collection/body: it might be a retired middle shot. Never silently omit it.
    if(form.end&&draft.baseRevisions.some(pin=>!exact.has(key(pin))))mergeRange='unavailable';
    else if(form.end){const first=originals.get(key(form.start))!,last=originals.get(key(form.end))!,scene=[...originals.values()].filter(shot=>shot.scene_id===first.scene_id&&baseline.get(shot.id)?.version===shot.version&&baseline.get(shot.id)?.value!==null).sort((a,b)=>compareKeys(a.order_key,b.order_key)),start=scene.findIndex(shot=>key(shot)===key(first)),end=scene.findIndex(shot=>key(shot)===key(last));
      if(start<0||end<=start||end-start+1>16)mergeRange='invalid';else{const range=scene.slice(start,end+1);range.forEach(add);mergeRange=form.template&&range.some(shot=>key(shot)===key(form.template!))?'complete':'incomplete';}}
  }
  const shotPins=[...pins.values()].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0),allPins=query.section==='shots'?shotPins:draft.baseRevisions;
  if(body.kind==='shot_fields'&&query.structureIds)throw new WorkbenchDraftError('INVALID_INPUT','structure identity query requires a structure draft');
  const identityIds=body.kind==='shot_structure'?(query.structureIds??(body.form.kind==='split'?body.form.parts.map(part=>part.id):[body.form.into.id])):[],occupied=identityIds.length?historicalIds(stored.state):null;
  const structureIdentities=identityIds.map(id=>({id,state:occupied!.has(id)?'in_native_history' as const:'not_in_native_history' as const}));
  const binding={ownerScope:draft.ownerScope,target:draft.target,draftId:draft.draftId,draftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,snapshotRevision:head.revision.number,writeVersion:stored.writeVersion,section:query.section,limit:query.limit??20,structureIds:identityIds};
  const start=query.cursor?decodeReadCursor(binding,query.cursor,z.number().int().min(1).max(allPins.length)):0;
  if(start>=allPins.length&&start!==0)throw new WorkbenchDraftError('INVALID_INPUT','comparison cursor position');
  const currentShots=new Map(head.shots.map(shot=>[shot.id,shot])),edits=new Map(body.kind==='shot_fields'?body.edits.map(edit=>[key(edit.shot),edit.fields]):[]);
  const header={contractVersion:1 as const,meaning:'read_only_saved_draft_comparison' as const,ownerScope:draft.ownerScope,target:draft.target,draftId:draft.draftId,draftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,baseline:{snapshotRevision:draft.base.snapshotRevision,writeVersion:draft.base.writeVersion},current:{snapshotRevision:head.revision.number,writeVersion:stored.writeVersion},structureIdentities,mergeRange,total:allPins.length};
  const row=(pin:{id:string;version:number})=>{
    if(query.section==='shots'){const original=originals.get(key(pin));if(!original)throw new WorkbenchDraftError('STORAGE_FAILED','original comparison shot unavailable');const fields=edits.get(key(pin));return {pin,original,local:fields?applyShotRevisionFields(original,fields):null,current:currentShots.get(pin.id)??null,hasRawInput:body.kind==='shot_fields'?!!body.form&&key(body.form.shot)===key(pin):true} satisfies WorkbenchDraftShotComparison;}
    const old=baseline.get(pin.id),now=current.get(pin.id),baselineCurrentVersion=old?.value?old.version:null,currentVersion=now?.version??null;
    return {pin,collection:old?.collection??now?.collection??null,baselineCurrentVersion,currentVersion,exactPinAvailable:exact.has(key(pin)),historicalPin:baselineCurrentVersion!==pin.version,changed:baselineCurrentVersion!==currentVersion};
  };
  // Keep each full object intact: shrink the page, or fail explicitly if one row cannot fit.
  const items=allPins.slice(start,start+(query.limit??20)).map(row);
  while(true){const next=start+items.length,page={...header,section:query.section,items,nextCursor:next<allPins.length?encodeReadCursor(binding,next):null};try{return draftCapture(WorkbenchDraftPreviewPageSchema,page,WORKBENCH_DRAFT_PREVIEW_BYTES-65536);}catch(problem){if(!(problem instanceof WorkbenchDraftError)||problem.code!=='INPUT_LIMIT'||items.length<=1)throw problem;items.pop();}}
}
