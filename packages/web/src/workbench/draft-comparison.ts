import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import type {WorkbenchDraftPreviewPage,WorkbenchDraftPreviewQuery} from '@camery/ir/workbench-draft-preview';
import {applyShotRevisionFields} from '@camery/ir/shot-revision';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError} from '../api.js';
import {freezeScreenplayPreparation} from '../screenplay-prepare-pending.js';

/** A preview is bound to the selected saved record and one actual native head, never a new draft. */
export function captureDraftComparison(page:WorkbenchDraftPreviewPage,draft:WorkbenchDraft,query:WorkbenchDraftPreviewQuery){
  if(draft.kind!=='content')throw new ApiError('INVALID_REQUEST');
  const key=(pin:{id:string;version:number})=>pin.id+'/'+pin.version,pins=new Set(draft.baseRevisions.map(key));
  if(!jsonEqual(page.ownerScope,draft.ownerScope)||!jsonEqual(page.target,draft.target)||page.draftId!==draft.draftId||page.draftRevision!==draft.draftRevision||page.bodyDigest!==draft.bodyDigest||!jsonEqual(page.baseline,{snapshotRevision:draft.base.snapshotRevision,writeVersion:draft.base.writeVersion})||page.current.snapshotRevision!==query.expectedSnapshotRevision||page.current.writeVersion!==query.expectedWriteVersion||page.section!==query.section||page.items.length>(query.limit??20)||page.items.length>page.total||page.nextCursor!==null&&!page.items.length||new Set(page.items.map(row=>key(row.pin))).size!==page.items.length||page.items.some(row=>!pins.has(key(row.pin))))throw new ApiError('BAD_RESPONSE');
  if(page.section==='read_set'&&page.total!==draft.baseRevisions.length)throw new ApiError('BAD_RESPONSE');
  const body=draft.body,shotPins=body.kind==='shot_fields'?[...body.edits.map(edit=>edit.shot),...(body.form?[body.form.shot]:[])]:body.form.kind==='split'?[body.form.target]:null;
  const identityIds=body.kind==='shot_structure'?(query.structureIds??(body.form.kind==='split'?body.form.parts.map(part=>part.id):[body.form.into.id])):[];
  if(body.kind==='shot_fields'&&query.structureIds||!jsonEqual(page.structureIdentities.map(row=>row.id),identityIds))throw new ApiError('BAD_RESPONSE');
  if((shotPins!==null)!==(page.mergeRange==='not_applicable'))throw new ApiError('BAD_RESPONSE');
  // The host alone can discover merge middle shots, but field/split targets and the entire read-set order are already exact locally.
  const expected=page.section==='read_set'?draft.baseRevisions:shotPins===null?null:[...new Map(shotPins.map(pin=>[key(pin),pin])).values()].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
  if(page.total>0&&!page.items.length)throw new ApiError('BAD_RESPONSE');
  if(expected!==null){const start=page.items.length?expected.findIndex(pin=>key(pin)===key(page.items[0]!.pin)):0;if(page.total!==expected.length||start<0||!query.cursor&&start!==0||query.cursor&&start===0||page.items.some((row,index)=>!expected[start+index]||key(expected[start+index]!)!==key(row.pin))||(page.nextCursor!==null)!==(start+page.items.length<expected.length))throw new ApiError('BAD_RESPONSE');}
  if(page.section==='shots')for(const row of page.items){const edit=draft.body.kind==='shot_fields'?draft.body.edits.find(value=>key(value.shot)===key(row.pin)):null,local=edit?applyShotRevisionFields(row.original,edit.fields):null,hasRawInput=draft.body.kind==='shot_fields'?!!draft.body.form&&key(draft.body.form.shot)===key(row.pin):true;if(!jsonEqual(local,row.local)||row.hasRawInput!==hasRawInput||row.original.rendition_id!==draft.contextRef.rendition.id||draft.contextRef.scope.kind==='scene'&&row.original.scene_id!==draft.contextRef.scope.id)throw new ApiError('BAD_RESPONSE');}
  freezeScreenplayPreparation(page);return page;
}
