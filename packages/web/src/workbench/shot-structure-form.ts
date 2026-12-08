import {StructurePartFormSchema,ShotStructureFormSchema,type ShotStructureForm,type StructurePartForm} from '@camery/ir/storyboard-edit-form';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {ShotStructureError,SHOT_STRUCTURE_SHOT_BYTES,type ShotStructureCommand} from '@camery/ir/shot-structure';
import {compileRawShotStructure} from '@camery/ir/shot-structure-form-command';
import {snapshotJson} from '@camery/methods/json';
import {newAnchorId} from '../anchor-library-file.js';
import {ApiError} from '../api.js';
import {storyboardPin} from './projection.js';

export {StructurePartFormSchema,ShotStructureFormSchema};
export type {StructurePartForm,ShotStructureForm};
export function structureSceneShots(projection:StoryboardWorkbench,start:{id:string;version:number}){const shots=new Map(projection.rhythm.source.shots.map(row=>[row.id,row])),original=shots.get(start.id);if(!original||original.version!==start.version)throw new ApiError('INVALID_REQUEST');return projection.rhythm.spans.flatMap(span=>{const shot=shots.get(span.shot.id)!;return shot.scene_id===original.scene_id?[shot]:[];});}
export function structureMergeSources(projection:StoryboardWorkbench,form:Extract<ShotStructureForm,{kind:'merge'}>){const rows=structureSceneShots(projection,form.start),start=rows.findIndex(row=>row.id===form.start.id),end=form.end?rows.findIndex(row=>storyboardPin(row)===storyboardPin(form.end!)):-1;return end>start&&end-start<16?rows.slice(start,end+1):[];}
export function structurePartForm(projection:StoryboardWorkbench,target:{id:string;version:number},copyText:boolean):StructurePartForm{const original=projection.rhythm.source.shots.find(row=>storyboardPin(row)===storyboardPin(target));if(!original)throw new ApiError('INVALID_REQUEST');try{snapshotJson(original,SHOT_STRUCTURE_SHOT_BYTES,65536);}catch{throw new ApiError('INPUT_LIMIT');}return StructurePartFormSchema.parse({id:newAnchorId(),displayNo:original.display_no??'',visualPurpose:copyText?original.visual_purpose:'',action:copyText?original.action:'',planned:'',measured:'',boundaryAfter:''});}
export function newShotStructureForm(projection:StoryboardWorkbench,target:{id:string;version:number},kind:'split'|'merge'):ShotStructureForm{
  if(kind==='split')return {kind,target,parts:[structurePartForm(projection,target,true),structurePartForm(projection,target,true)]};
  const rows=structureSceneShots(projection,target),index=rows.findIndex(row=>row.id===target.id);if(index===rows.length-1)throw new ApiError('INVALID_REQUEST');return {kind,start:target,end:null,template:null,into:structurePartForm(projection,target,false)};
}
export function shotStructureFormMatches(projection:StoryboardWorkbench,form:ShotStructureForm){
  const source=projection.rhythm.source,original=form.kind==='split'?form.target:form.start;if(!source.shots.some(row=>storyboardPin(row)===storyboardPin(original)))return false;
  const parts=form.kind==='split'?form.parts:[form.into],occupied=new Set(projection.readSet.map(row=>row.id));if(new Set(parts.map(row=>row.id)).size!==parts.length||parts.some(row=>occupied.has(row.id)||row.id===source.projectId||row.id===source.packageId))return false;
  if(form.kind==='merge'){const rows=structureSceneShots(projection,form.start);if(form.end&&!rows.some(row=>storyboardPin(row)===storyboardPin(form.end!))||form.template&&!rows.some(row=>storyboardPin(row)===storyboardPin(form.template!)))return false;}return true;
}
/** Compiles only on an explicit preview/freeze; raw missing values remain valid local form data. */
export function compileShotStructureForm(projection:StoryboardWorkbench,form:ShotStructureForm,applicationId:string):ShotStructureCommand{
  if(!shotStructureFormMatches(projection,form))throw new ApiError('INVALID_REQUEST');try{return compileRawShotStructure(projection,form,applicationId);}catch(problem){if(problem instanceof ShotStructureError)throw new ApiError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':'INVALID_REQUEST');throw problem;}
}
