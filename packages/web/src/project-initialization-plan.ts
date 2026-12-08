import {ProjectInitializationPlanSchema,PROJECT_INITIALIZATION_PLAN_FILE_BYTES,type ProjectInitializationPlan} from '@camery/ir/project-initialization-plan';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';

export function captureProjectInitializationPlan(input:unknown):ProjectInitializationPlan{
  try{const plan=ProjectInitializationPlanSchema.parse(snapshotJson(input,PROJECT_INITIALIZATION_PLAN_FILE_BYTES));Object.freeze(plan.scope);Object.freeze(plan.project);return Object.freeze(plan);}catch{throw new ApiError('INVALID_REQUEST');}
}
/** A local proposal export contains no DB/native identity or installer binding; it cannot create a project. */
export function exportProjectInitializationPlan(input:ProjectInitializationPlan):void{
  const plan=captureProjectInitializationPlan(input),text=JSON.stringify(plan,null,2)+'\n';if(new TextEncoder().encode(text).length>PROJECT_INITIALIZATION_PLAN_FILE_BYTES)throw new ApiError('INPUT_LIMIT');
  const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`project-initialization-plan-${encodeURIComponent(plan.project.initializationId)}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
