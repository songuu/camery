import {BlockingPlanSchema,BlockingPlanError,type BlockingPlan,type CameraPlacement} from './blocking-plan.js';
import {BlockingContextSchema,blockingContextMatches,type BlockingContext} from './blocking-context.js';
import {cameraSceneOrientation} from './camera-scene-orientation.js';
export {cameraSceneOrientation} from './camera-scene-orientation.js';

function assertContext(value:BlockingContext){const s=value.source;if(!blockingContextMatches({expectedProjectId:s.projectId,expectedSnapshotRevision:s.snapshotRevision,expectedWriteVersion:s.writeVersion,scene:s.scene,director:s.director,sceneRoot:s.sceneRoot},value))throw new BlockingPlanError('INVALID_INPUT','complete blocking reference source binding');}
function matchReferences(axis:BlockingPlan['layout']['axis'],camera:CameraPlacement,value:BlockingContext,assets:ReadonlyMap<string,BlockingContext['assetDeclarations'][number]>){
  const orientation=cameraSceneOrientation(axis,camera);
  const views=value.views.map(view=>{const ref=view.asset,asset=ref?assets.get(ref.assetId):undefined;const reason=view.root.version!==value.sceneRoot.version?'root_version_changed' as const:!view.sceneOrientation?'orientation_not_declared' as const:view.sceneOrientation!==orientation.orientation?'different_orientation' as const:!ref?'no_image_reference' as const:ref.mediaType!=='image'||!asset||asset.version!==ref.assetVersion||asset.status!=='ready'||asset.mediaType!=='image'||asset.sha256!==ref.sha256?'image_declaration_unavailable' as const:'matching_declared_view' as const;return {view:{id:view.id,version:view.version},label:view.label,orientation:view.sceneOrientation??null,asset:ref?{...ref}:ref,eligible:reason==='matching_declared_view',reason};});
  const candidates=views.filter(row=>row.eligible);
  return {...orientation,cameraId:camera.id,views,candidates,selection:candidates.length===1?'single_suggestion' as const:candidates.length?'multiple_candidates' as const:'no_candidate' as const,mediaProof:'not_loaded' as const,nativeState:'not_changed' as const};
}

export function suggestBlockingSceneReferences(planInput:BlockingPlan,contextInput:BlockingContext,cameraId:string){
  const plan=BlockingPlanSchema.safeParse(planInput),context=BlockingContextSchema.safeParse(contextInput);if(!plan.success||!context.success)throw new BlockingPlanError('INVALID_INPUT','complete blocking reference inputs');const value=context.data,s=value.source,basis=plan.data.basedOn;
  const {writeVersion:_writeVersion,packageDigest:_packageDigest,...sourceBasis}=s;
  // Schema parsing fixes property order. A plan cannot borrow another source view's catalogue or director statement.
  const {contextDigest,...planBasis}=basis;if(contextDigest!==value.digest||JSON.stringify(planBasis)!==JSON.stringify(sourceBasis))throw new BlockingPlanError('CONFLICT','exact blocking context basis');
  assertContext(value);
  const camera=plan.data.layout.cameras.find(row=>row.id===cameraId);if(!camera)throw new BlockingPlanError('NOT_FOUND','declared camera placement');
  return matchReferences(plan.data.layout.axis,camera,value,new Map(value.assetDeclarations.map(row=>[row.id,row])));
}

/** Fixed local source, one selected camera at a time. This does not prove a whole layout or an adopted shot binding. */
export function createDraftCameraReferencePreview(contextInput:BlockingContext){
  const parsed=BlockingContextSchema.safeParse(contextInput);if(!parsed.success)throw new BlockingPlanError('INVALID_INPUT','complete local camera reference context');
  const value=parsed.data;assertContext(value);const assets=new Map(value.assetDeclarations.map(row=>[row.id,row]));
  // Capture the catalogue once so dragging a point does not repeatedly parse the complete screenplay/context.
  return (axis:BlockingPlan['layout']['axis'],camera:CameraPlacement)=>({...matchReferences(axis,camera,value,assets),meaning:'local_camera_reference_preview' as const});
}
