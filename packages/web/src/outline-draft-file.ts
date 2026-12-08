import {z} from 'zod';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {Hash,Id,Integer} from '@camery/script/contracts';
import {GenreId,OutlineOutputSchema,type OutlineOutput} from '@camery/script/outline/contracts';
import {OutlineSourceSelectionSchema,type OutlineRunView} from '@camery/script/outline/http';

export const OUTLINE_DRAFT_FILE_BYTES=8_388_608;
export interface OutlineEditableDraft{output:OutlineOutput;reason:string;assessments:Record<string,{judgment:''|'participates'|'label_only';reason:string}>;waivers:Record<string,string>}
export interface OutlineDraftSnapshot extends OutlineEditableDraft{original:boolean}
const raw=(max:number)=>z.string().max(max),local=raw(64),s=OutlineOutputSchema.shape,a=s.adaptation.shape,r=s.recipe.shape,c=s.characters.element.shape,b=s.beats.element.shape,e=s.episodes.element.shape,t=s.assets.element.shape,u=s.plotUnits.element.shape,n=s.seasonEngine.shape;
const refs=z.array(b.characterIds.element).max(500);
const RawOutput=z.strictObject({
  adaptation:z.strictObject({...a,title:raw(120),logline:raw(1000),audience:raw(500),promise:raw(1000),centralConflict:raw(1000),decisions:z.array(z.strictObject({...a.decisions.element.shape,reason:raw(1000)})).max(128)}),
  recipe:z.strictObject({...r,collision:raw(1000),signatureScenes:z.array(z.strictObject({...r.signatureScenes.element.shape,description:raw(1000),beatIds:refs})).max(32),failureModes:z.array(raw(500)).max(16),ablations:z.array(z.strictObject({...r.ablations.element.shape,affectedBeatIds:refs,removalEffect:raw(1000),reason:raw(1000)})).max(2)}),
  characters:z.array(z.strictObject({...c,name:raw(120),desire:raw(500),obstacle:raw(500),arc:raw(1000)})).max(64),
  beats:z.array(z.strictObject({...b,episodeNumber:z.number(),order:z.number(),characterIds:refs,goal:raw(500),conflict:raw(500),turn:raw(500),consequence:raw(500)})).max(500),
  episodes:z.array(z.strictObject({...e,number:z.number(),title:raw(120),synopsis:raw(2000),beatIds:refs,openingHook:z.strictObject({...e.openingHook.shape,text:raw(500),beatId:local,estimatedSecond:z.number()}),stakes:z.strictObject({...e.stakes.shape,text:raw(500),beatId:local,estimatedSecond:z.number()}),cliffhanger:z.strictObject({...e.cliffhanger.shape,text:raw(500),beatId:local}),emotionIntensity:z.number()})).max(100),
  assets:z.array(z.strictObject({...t,name:raw(120),description:raw(1000),narrativeRole:raw(1000),characterId:local.nullable(),beatIds:refs,propStates:z.array(z.strictObject({...t.propStates.element.shape,beatId:local,before:raw(500),after:raw(500),reason:raw(500)})).max(100)})).max(256),
  plotUnits:z.array(z.strictObject({...u,episodeNumbers:z.array(z.number()).max(100),beatIds:refs,pressure:raw(1000),escalation:raw(1000),reversal:raw(1000),release:raw(1000),nextCrisis:raw(1000)})).max(100),
  seasonEngine:z.strictObject({...n,centralQuestion:raw(1000),protagonistGoal:raw(1000),opposition:raw(1000),repeatablePressure:raw(1000),escalation:raw(1000),endState:raw(1000),characterIds:refs,plotUnitIds:refs}),
});
const Owner=z.strictObject({tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema});
export type OutlineDraftFileOwner=z.infer<typeof Owner>;
const Pin=z.strictObject({runId:Id,runDigest:Hash,candidateDigest:Hash,brief:z.strictObject({briefId:Id,revision:Integer.min(1),digest:Hash}),source:z.strictObject({descriptor:OutlineSourceSelectionSchema,digest:Hash})});
const issueId=z.string().min(1).max(300).refine(value=>!['__proto__','constructor','prototype'].includes(value));
// Lists preserve stale authored reasons too, without the generic JSON object's 256-key ceiling.
const Snapshot=z.strictObject({output:RawOutput,reason:raw(1000),original:z.boolean(),assessments:z.array(z.strictObject({genre:GenreId,judgment:z.enum(['','participates','label_only']),reason:raw(1000)})).max(3),waivers:z.array(z.strictObject({issueId,reason:raw(1000)})).max(8192)}).refine(value=>new Set(value.assessments.map(item=>item.genre)).size===value.assessments.length&&new Set(value.waivers.map(item=>item.issueId)).size===value.waivers.length);
const FileSchema=z.strictObject({schema:z.literal('camery.outline-review-draft/local-v1'),owner:Owner,pin:Pin,snapshot:Snapshot,savedAt:z.iso.datetime({precision:3}),authority:z.literal('local_edit_only')});
export type OutlineDraftFile=z.infer<typeof FileSchema>;
export class OutlineDraftFileError extends Error{
  override readonly name='OutlineDraftFileError';
  constructor(readonly code:'INPUT_LIMIT'|'INVALID_FILE'|'UNAVAILABLE_SOURCE'){super(`Local outline review draft failed (${code})`);}
}
function capture(input:unknown):OutlineDraftFile{try{return FileSchema.parse(snapshotJson(input,OUTLINE_DRAFT_FILE_BYTES));}catch(problem){throw new OutlineDraftFileError(problem instanceof JsonBoundaryError&&problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_FILE');}}
function pin(view:OutlineRunView){
  if(!view.candidate||view.candidateDigest!==view.candidate.digest||view.review!==null||view.reviewStatus!==null||view.briefId!==view.brief.briefId||view.briefRevision!==view.brief.revision)throw new OutlineDraftFileError('UNAVAILABLE_SOURCE');
  return Pin.parse({runId:view.runId,runDigest:view.runDigest,candidateDigest:view.candidate.digest,brief:{briefId:view.brief.briefId,revision:view.brief.revision,digest:view.brief.digest},source:{descriptor:view.source.descriptor,digest:view.source.digest}});
}
export function readOutlineDraftFile(bytes:Uint8Array):OutlineDraftFile{
  if(bytes.byteLength>OUTLINE_DRAFT_FILE_BYTES)throw new OutlineDraftFileError('INPUT_LIMIT');
  let input:unknown;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new OutlineDraftFileError('INVALID_FILE');}return capture(input);
}
export type OutlineDraftFileMatch='same_record'|'different_owner'|'different_candidate'|'different_brief'|'different_source'|'unavailable';
export function outlineDraftFileMatch(file:OutlineDraftFile,owner:OutlineDraftFileOwner,view:OutlineRunView):OutlineDraftFileMatch{
  if(file.owner.tenantId!==owner.tenantId||file.owner.projectKey!==owner.projectKey||file.owner.subjectId!==owner.subjectId)return 'different_owner';
  let expected:z.infer<typeof Pin>;try{expected=pin(view);}catch{return 'unavailable';}
  if(file.pin.runId!==expected.runId||file.pin.runDigest!==expected.runDigest||file.pin.candidateDigest!==expected.candidateDigest)return 'different_candidate';
  if(JSON.stringify(file.pin.brief)!==JSON.stringify(expected.brief))return 'different_brief';
  if(JSON.stringify(file.pin.source)!==JSON.stringify(expected.source))return 'different_source';
  return 'same_record';
}
export function outlineDraftFileSnapshot(file:OutlineDraftFile):OutlineDraftSnapshot{
  const value=structuredClone(file.snapshot);return {output:value.output,reason:value.reason,original:value.original,assessments:Object.fromEntries(value.assessments.map(item=>[item.genre,{judgment:item.judgment,reason:item.reason}] as const)),waivers:Object.fromEntries(value.waivers.map(item=>[item.issueId,item.reason] as const))};
}
export function exportOutlineDraftFile(owner:OutlineDraftFileOwner,view:OutlineRunView,snapshot:OutlineDraftSnapshot):void{
  const file=capture({schema:'camery.outline-review-draft/local-v1',owner,pin:pin(view),snapshot:{output:snapshot.output,reason:snapshot.reason,original:snapshot.original,assessments:Object.entries(snapshot.assessments).map(([genre,value])=>({genre,...value})),waivers:Object.entries(snapshot.waivers).map(([key,value])=>({issueId:key,reason:value}))},savedAt:new Date().toISOString(),authority:'local_edit_only'}),blob=new Blob([JSON.stringify(file)],{type:'application/json;charset=utf-8'});
  if(blob.size>OUTLINE_DRAFT_FILE_BYTES)throw new OutlineDraftFileError('INPUT_LIMIT');
  const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`outline-local-review-draft-${file.pin.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
