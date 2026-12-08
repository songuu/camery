import {z} from 'zod';
import {StableId} from '@camery/ir';
import {WorkbenchDraftSchema,type WorkbenchDraft} from '@camery/ir/workbench-draft';
import {WorkbenchDraftCandidateSubmitSchema,type WorkbenchDraftCandidateSubmit} from '@camery/ir/workbench-draft-candidate';
import {StoryboardWorkbenchSchema} from '@camery/ir/storyboard-workbench';
import {WorkbenchStateSchema} from '@camery/ir/workbench';
import {ShotRevisionCommandSchema} from '@camery/ir/shot-revision';
import {compileRawShotStructure} from '@camery/ir/shot-structure-form-command';
import {snapshotJson} from '@camery/methods/json';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ApiError} from '../api.js';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../screenplay-prepare-pending.js';
import {ShotStructureScopeSchema} from './shot-structure-draft.js';
import {captureShotRevisionPending,captureShotRevisionCandidate,type ShotRevisionPending} from './shot-revision-pending.js';
import {captureStructurePending,captureStructureCandidate,type ShotStructurePending} from './shot-structure-pending.js';

export const DRAFT_CANDIDATE_PENDING_BYTES=14680064;
const Pending=z.strictObject({schema:z.literal('camery.workbench-draft-candidate/local-v1'),scope:ShotStructureScopeSchema,actorId:StableId,baseline:WorkbenchStateSchema,projection:StoryboardWorkbenchSchema,draft:WorkbenchDraftSchema,command:WorkbenchDraftCandidateSubmitSchema});
export type DraftCandidatePending=z.infer<typeof Pending>;
const native=new WeakMap<object,ShotRevisionPending|ShotStructurePending>();
export const draftCandidateOrigin=(draft:WorkbenchDraft)=>{if(draft.kind!=='content')throw new ApiError('INVALID_REQUEST');return {draftId:draft.draftId,draftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,bodyKind:draft.body.kind};};
export function captureDraftCandidatePending(input:unknown):DraftCandidatePending{
  try{const entry=Pending.parse(snapshotJson(input,DRAFT_CANDIDATE_PENDING_BYTES,65536)),d=entry.draft,c=entry.command,b=d.base,q=entry.projection.rhythm.query,pin=(row:{id:string;version:number})=>row.id+'/'+row.version,pins=new Set(entry.projection.readSet.map(pin));
    if(d.kind!=='content')throw new ApiError('INVALID_REQUEST');
    if(d.ownerScope.tenantId!==entry.scope.tenantId||d.ownerScope.projectId!==entry.scope.projectId||d.ownerScope.authorId!==entry.scope.userId||d.archivedAt!==null||c.draftId!==d.draftId||c.expectedDraftRevision!==d.draftRevision||c.bodyDigest!==d.bodyDigest||c.expectedProjectId!==b.projectId||c.expectedSnapshotRevision!==b.snapshotRevision||c.expectedWriteVersion!==b.writeVersion||entry.projection.digest!==b.projectionDigest||entry.projection.rhythm.source.packageId!==b.packageId||!jsonEqual(q.episode,d.contextRef.episode)||!jsonEqual(q.rendition,d.contextRef.rendition)||q.timing!==b.timing||pins.size!==d.baseRevisions.length||d.baseRevisions.some(row=>!pins.has(pin(row))))throw new ApiError('INVALID_REQUEST');
    const common={scope:entry.scope,actorId:entry.actorId,baseline:entry.baseline,projection:entry.projection};
    if(q.expectedProjectId!==b.projectId||q.expectedSnapshotRevision!==b.snapshotRevision||q.expectedWriteVersion!==b.writeVersion)throw new ApiError('INVALID_REQUEST');
    if(d.contextRef.scope.kind==='scene'){const sceneId=d.contextRef.scope.id,body=d.body,targets=body.kind==='shot_fields'?body.edits.map(edit=>edit.shot):body.form.kind==='split'?[body.form.target]:[body.form.start,...(body.form.end?[body.form.end]:[]),...(body.form.template?[body.form.template]:[])],shots=new Map(entry.projection.rhythm.source.shots.map(shot=>[pin(shot),shot]));if(!entry.projection.rhythm.source.scenes.some(scene=>scene.id===sceneId)||targets.some(target=>shots.get(pin(target))?.scene_id!==sceneId))throw new ApiError('INVALID_REQUEST');}
    if(d.body.kind==='shot_fields'){if(d.body.form||!d.body.edits.length)throw new ApiError('DRAFT_NOT_READY');native.set(entry,captureShotRevisionPending({schema:'camery.shot-revision-pending/local-v1',...common,command:ShotRevisionCommandSchema.parse({...q,applicationId:c.applicationId,projectionDigest:b.projectionDigest,edits:d.body.edits})}));}
    else native.set(entry,captureStructurePending({schema:'camery.shot-structure-pending/local-v1',...common,command:compileRawShotStructure(entry.projection,d.body.form,c.applicationId)}));
    freezeScreenplayPreparation(entry);return entry;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('INVALID_REQUEST');}
}
export function nativeDraftCandidate(entry:DraftCandidatePending){const value=native.get(entry);if(!value)throw new ApiError('INVALID_REQUEST');return value;}
export function captureDraftLinkedCandidate(input:unknown,entry:DraftCandidatePending){const original=nativeDraftCandidate(entry),value=original.schema==='camery.shot-revision-pending/local-v1'||original.schema==='camery.shot-revision-pending/local-v2'?captureShotRevisionCandidate(input,original):captureStructureCandidate(input,original);if(!jsonEqual(value.authorDraft,draftCandidateOrigin(entry.draft)))throw new ApiError('BAD_RESPONSE');return value;}
export async function readDraftCandidatePending(bytes:Uint8Array){if(bytes.byteLength>DRAFT_CANDIDATE_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');let raw:unknown;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}const entry=captureDraftCandidatePending(raw),{digest,...body}=entry.projection,{digest:inner,...rhythm}=entry.projection.rhythm;if(await screenplayPreparationHash(body)!==digest||await screenplayPreparationHash(rhythm)!==inner||await screenplayPreparationHash(entry.draft.body)!==entry.draft.bodyDigest)throw new ApiError('BAD_RESPONSE');return entry;}
export function exportDraftCandidatePending(input:DraftCandidatePending){const entry=captureDraftCandidatePending(input),url=URL.createObjectURL(new Blob([JSON.stringify(entry)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`draft-candidate-${entry.command.applicationId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
export function savedDraftSubmitCommand(draft:WorkbenchDraft,applicationId:string):WorkbenchDraftCandidateSubmit{return WorkbenchDraftCandidateSubmitSchema.parse({draftId:draft.draftId,applicationId,expectedProjectId:draft.base.projectId,expectedDraftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,expectedSnapshotRevision:draft.base.snapshotRevision,expectedWriteVersion:draft.base.writeVersion});}
