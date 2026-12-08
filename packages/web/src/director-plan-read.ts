import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {DirectorPlanSchema,DIRECTOR_PLAN_BYTES,DIRECTOR_SCENE_CONTEXT_BYTES,type DirectorPlan} from '@camery/ir/director-plan';
import {DirectorSceneContextSchema,directorSceneContextMatches,type DirectorSceneContext} from '@camery/ir/director-scene-context';
import {WorkbenchStateSchema,WorkbenchSnapshotSchema,WorkbenchObjectHistorySchema,type WorkbenchState} from '@camery/ir/workbench';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export interface DirectorFormalView{head:WorkbenchState;context:DirectorSceneContext;plan:DirectorPlan|null}
const sameBase=(value:{projectKey:string;projectId:string;snapshotRevision:number;writeVersion:number},head:WorkbenchState)=>value.projectKey===head.projectKey&&value.projectId===head.projectId&&value.snapshotRevision===head.snapshotRevision&&value.writeVersion===head.writeVersion;

/** A single actual adopted read, independent of any local draft or candidate ACK. */
export function captureDirectorFormalView(headInput:unknown,sceneId:string,contextInput:unknown,snapshotInput:unknown):DirectorFormalView{
  try{
    const head=WorkbenchStateSchema.parse(snapshotJson(headInput,32768,128));if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
    const context=DirectorSceneContextSchema.parse(snapshotJson(contextInput,DIRECTOR_SCENE_CONTEXT_BYTES,65536)),snapshot=WorkbenchSnapshotSchema.parse(snapshotJson(snapshotInput,1048576,65536));
    if(context.projectKey!==head.projectKey||context.scene.id!==sceneId||!directorSceneContextMatches({expectedProjectId:head.projectId,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,scene:{id:sceneId,version:context.scene.version}},context)||!sameBase(snapshot,head)||snapshot.schemaVersion!==head.schemaVersion||snapshot.scope.kind!=='scene'||snapshot.scope.id!==sceneId||snapshot.renditionId!==null||snapshot.nextCursor!==null||snapshot.rows.length>1||snapshot.rows.some(row=>row.role!=='owned'||row.ref.collection!=='director_plans')||snapshot.counts.length>1||snapshot.counts.some(row=>row.collection!=='director_plans'||row.count!==snapshot.rows.length)||(snapshot.counts[0]?.count??0)!==snapshot.rows.length)throw new ApiError('BAD_RESPONSE');
    const row=snapshot.rows[0],plan=row?DirectorPlanSchema.parse(snapshotJson(row.value,DIRECTOR_PLAN_BYTES,65536)):null;
    if(plan&&(plan.id!==row!.ref.id||plan.version!==row!.ref.version||plan.basedOn.projectId!==head.projectId||plan.basedOn.packageId!==context.source.packageId||plan.basedOn.scene.id!==sceneId||plan.basedOn.snapshotRevision>head.snapshotRevision))throw new ApiError('BAD_RESPONSE');
    const value={head,context,plan};freezeScreenplayPreparation(value);return value;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
export function captureDirectorLatestScene(input:unknown,head:WorkbenchState,sceneId:string){
  try{const value=WorkbenchObjectHistorySchema.parse(snapshotJson(input,983040,65536)),row=value.items[0];if(!sameBase(value,head)||value.collection!=='scenes'||value.objectId!==sceneId||value.items.length!==1||!row||row.deleted||row.ref.collection!=='scenes'||row.ref.id!==sceneId||row.snapshotRevision>head.snapshotRevision)throw new ApiError('BAD_RESPONSE');return StoryboardPackageV09.shape.scenes.element.parse(row.value);}catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}

/** Membership/version comparison at the captured formal snapshot; it never rebases a plan. */
export function directorSourceChanges(plan:DirectorPlan,context:DirectorSceneContext){
  const actual=new Map(context.source.readSet.map(row=>[row.id,row.version])),original=new Map(plan.basedOn.readSet.map(row=>[row.id,row.version]));
  return [...new Set([...original.keys(),...actual.keys()])].flatMap(id=>original.get(id)===actual.get(id)?[]:[{id,originalVersion:original.get(id)??null,currentVersion:actual.get(id)??null}]);
}
export function captureDirectorHistory(input:unknown,view:DirectorFormalView,beforeVersion?:number){
  try{
    const current=view.plan;if(!current)throw new ApiError('INVALID_REQUEST');const value=WorkbenchObjectHistorySchema.parse(snapshotJson(input,983040,65536));
    if(!sameBase(value,view.head)||value.collection!=='director_plans'||value.objectId!==current.id||value.items.length>5||value.items.length===0&&value.nextCursor!==null)throw new ApiError('BAD_RESPONSE');
    let upper=beforeVersion??Infinity;const items=value.items.map(row=>{if(row.ref.collection!=='director_plans'||row.ref.id!==current.id||row.ref.version>=upper||row.ref.version>current.version||row.snapshotRevision>view.head.snapshotRevision)throw new ApiError('BAD_RESPONSE');upper=row.ref.version;
      const plan=row.value?DirectorPlanSchema.parse(snapshotJson(row.value,DIRECTOR_PLAN_BYTES,65536)):null;
      if(plan&&(plan.basedOn.projectId!==view.head.projectId||plan.basedOn.packageId!==view.context.source.packageId||plan.basedOn.scene.id!==view.context.scene.id||plan.basedOn.snapshotRevision>row.snapshotRevision))throw new ApiError('BAD_RESPONSE');return {...row,value:plan};});
    if(beforeVersion===undefined&&(!value.items[0]||!jsonEqual(value.items[0].value,current)))throw new ApiError('BAD_RESPONSE');
    const result={...value,items};freezeScreenplayPreparation(result);return result;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
