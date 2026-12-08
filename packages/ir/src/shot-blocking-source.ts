import type {StoryboardPackageV09} from './anchor-native-schema.js';
import {BlockingPlanError,type BlockingPlan} from './blocking-plan.js';
import {blockingSourceMatches,type BlockingSourceFacts} from './blocking-source.js';
import {cameraSceneOrientation} from './camera-scene-orientation.js';
import type {ShotBlockingChoice,ShotBlocking} from './shot-blocking.js';

type Source=BlockingSourceFacts;
const same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
/** Catalogue membership must be an owned source view matching this exact layout's original read set. */
export function eligibleShotSceneViews(plan:BlockingPlan,source:Source,cameraId:string){
  if(!blockingSourceMatches(plan,source))throw new BlockingPlanError('CONFLICT','exact layout source for camera reference');const camera=plan.layout.cameras.find(row=>row.id===cameraId);if(!camera)throw new BlockingPlanError('NOT_FOUND','camera in exact adopted layout version');const direction=cameraSceneOrientation(plan.layout.axis,camera),assets=new Map(source.assetDeclarations.map(row=>[row.id,row]));
  const candidates=source.views.filter(view=>{const ref=view.asset,asset=ref?assets.get(ref.assetId):undefined;return view.root.version===source.sceneRoot.version&&direction.orientation!==null&&view.sceneOrientation===direction.orientation&&ref?.mediaType==='image'&&asset?.version===ref.assetVersion&&asset.mediaType==='image'&&asset.status==='ready'&&asset.sha256===ref.sha256;});
  return {...direction,camera,candidates};
}
export function chooseShotBlockingReference(plan:BlockingPlan,source:Source,cameraId:string,choice:ShotBlockingChoice):ShotBlocking['reference']{
  const result=eligibleShotSceneViews(plan,source,cameraId);if(choice.kind==='none')return choice;
  if(choice.kind==='automatic'&&result.candidates.length!==1)throw new BlockingPlanError('CONFLICT','automatic scene reference requires exactly one eligible original view');
  const view=choice.kind==='automatic'?result.candidates[0]:result.candidates.find(row=>same(row,choice.view));if(!view?.asset)throw new BlockingPlanError('CONFLICT','explicit scene view is not an eligible original camera direction');
  const value={view:{id:view.id,version:view.version},asset:view.asset};return choice.kind==='automatic'?{kind:'automatic',...value}:{kind:'explicit',...value,reason:choice.reason};
}
/** Proves original camera/view declarations only, never current image bytes or an inferred lens/shot size. */
export function assertShotBlockingSource(shot:StoryboardPackageV09['shots'][number],plan:BlockingPlan,source:Source):void{
  const binding=shot.blocking;if(!binding||!same(binding.plan,plan)||shot.scene_id!==plan.basedOn.scene.id||!shot.camera_placement_id)throw new BlockingPlanError('CONFLICT','shot scene, adopted layout pin and camera identity');
  const reference=binding.reference,choice:ShotBlockingChoice=reference.kind==='automatic'?{kind:'automatic'}:reference.kind==='explicit'?{kind:'explicit',view:reference.view,reason:reference.reason}:reference,expected=chooseShotBlockingReference(plan,source,shot.camera_placement_id,choice);
  if(reference.kind!==expected.kind)throw new BlockingPlanError('CONFLICT','original scene reference selection');
  if(reference.kind!=='none'&&expected.kind!=='none'&&(!same(reference.view,expected.view)||reference.asset.assetId!==expected.asset.assetId||reference.asset.assetVersion!==expected.asset.assetVersion||reference.asset.sha256!==expected.asset.sha256||reference.asset.mediaType!==expected.asset.mediaType))throw new BlockingPlanError('CONFLICT','exact original scene view and image declaration');
}
