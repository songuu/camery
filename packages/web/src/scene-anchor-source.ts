import {StoryboardPackageV09} from '@camery/ir/anchor-native-schema';
import {WorkbenchSnapshotSchema,WorkbenchStateSchema,type WorkbenchState} from '@camery/ir/workbench';
import {snapshotJson} from '@camery/methods/json';
import {ApiError} from './api.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';

export type SceneAnchorScene=ReturnType<typeof StoryboardPackageV09.shape.scenes.element.parse>;
export type SceneAnchorLocation=ReturnType<typeof StoryboardPackageV09.shape.locations.element.parse>;
export interface SceneAnchorChoice{head:WorkbenchState;scene:SceneAnchorScene;location:SceneAnchorLocation;fromSpotId:string;toSpotId:string}
const PAGE_BYTES=1_048_576;
export const SCENE_ANCHOR_PAGE_SIZE=20;
export const SCENE_ANCHOR_LOCATION_PAGES=128;
export const SCENE_ANCHOR_SPOT_LIMIT=2048;

function page(input:unknown,expected:WorkbenchState,collection:'scenes'|'locations',sceneId?:string){
  const head=WorkbenchStateSchema.parse(snapshotJson(expected,32768,128));
  if(head.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');
  const value=WorkbenchSnapshotSchema.parse(snapshotJson(input,PAGE_BYTES,65536));
  if(value.projectKey!==head.projectKey||value.projectId!==head.projectId||value.schemaVersion!==head.schemaVersion||value.snapshotRevision!==head.snapshotRevision||value.writeVersion!==head.writeVersion||value.renditionId!==null||
    (sceneId?value.scope.kind!=='scene'||value.scope.id!==sceneId:value.scope.kind!=='project'||value.scope.id!==head.projectId))throw new ApiError('CONFLICT');
  if(value.rows.length>SCENE_ANCHOR_PAGE_SIZE||value.rows.some(row=>row.ref.collection!==collection)||value.counts.some(count=>count.collection!==collection)||new Set(value.counts.map(count=>count.collection)).size!==value.counts.length||new Set(value.rows.map(row=>row.ref.id)).size!==value.rows.length)throw new ApiError('BAD_RESPONSE');
  const total=value.counts.find(count=>count.collection===collection)?.count??0;
  if(total<value.rows.length||value.nextCursor!==null&&value.rows.length===0)throw new ApiError('BAD_RESPONSE');
  return {head,value,total};
}
export function captureSceneAnchorPage(input:unknown,expected:WorkbenchState){
  try{
    const {head,value,total}=page(input,expected,'scenes');
    if(value.rows.some(row=>row.role!=='owned'))throw new ApiError('BAD_RESPONSE');
    const result={head,rows:value.rows.map(row=>StoryboardPackageV09.shape.scenes.element.parse(row.value)),total,nextCursor:value.nextCursor};freezeScreenplayPreparation(result);return result;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
export function captureSceneLocationPage(input:unknown,expected:WorkbenchState,sceneId:string){
  try{
    const {head,value,total}=page(input,expected,'locations',sceneId);
    const result={head,rows:value.rows.map(row=>StoryboardPackageV09.shape.locations.element.parse(row.value)),total,nextCursor:value.nextCursor};freezeScreenplayPreparation(result);return result;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
/** Pins and endpoint IDs are copied only from a complete actual row, never inferred from display labels. */
export function captureSceneAnchorChoice(input:SceneAnchorChoice):SceneAnchorChoice{
  try{
    const head=WorkbenchStateSchema.parse(snapshotJson(input.head,32768,128)),scene=StoryboardPackageV09.shape.scenes.element.parse(snapshotJson(input.scene,PAGE_BYTES,65536)),location=StoryboardPackageV09.shape.locations.element.parse(snapshotJson(input.location,PAGE_BYTES,65536));
    if(head.schemaVersion!=='0.9.0-draft'||scene.location_id!==location.id||input.fromSpotId===input.toSpotId||!location.spots.some(spot=>spot.id===input.fromSpotId)||!location.spots.some(spot=>spot.id===input.toSpotId))throw new ApiError('BAD_RESPONSE');
    if(location.spots.length>SCENE_ANCHOR_SPOT_LIMIT)throw new ApiError('INPUT_LIMIT');
    const result={head,scene,location,fromSpotId:input.fromSpotId,toSpotId:input.toSpotId};freezeScreenplayPreparation(result);return result;
  }catch(problem){if(problem instanceof ApiError)throw problem;throw new ApiError('BAD_RESPONSE');}
}
