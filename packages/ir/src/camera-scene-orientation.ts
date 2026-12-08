import {BlockingLayoutSchema,CameraPlacementSchema,BlockingPlanError,type BlockingPlan,type CameraPlacement} from './blocking-plan.js';
import type {SceneViewOrientation} from './anchor-production.js';

/** Coarse view intent only, not a 180-degree continuity decision or measured camera calibration. */
export function cameraSceneOrientation(axis:BlockingPlan['layout']['axis'],camera:CameraPlacement):{orientation:SceneViewOrientation|null;reason:'explicit_wide'|'axis_heading'|'oblique_heading'|'axis_midpoint'|'position_heading_disagree'}{
  if(!BlockingLayoutSchema.shape.axis.safeParse(axis).success||!CameraPlacementSchema.safeParse(camera).success)throw new BlockingPlanError('INVALID_INPUT','declared axis and camera shape');
  if(camera.coverage==='wide')return {orientation:'wide',reason:'explicit_wide'};
  const ax=axis.to.x-axis.from.x,ay=axis.to.y-axis.from.y,dx=camera.lookAt.x-camera.position.x,dy=camera.lookAt.y-camera.position.y,axisLength=Math.hypot(ax,ay),directionLength=Math.hypot(dx,dy);
  if(axisLength<=1e-6||directionLength<=1e-6)throw new BlockingPlanError('INVALID_INPUT','nonzero declared axis and camera direction');
  const cosine=(ax*dx+ay*dy)/(axisLength*directionLength),along=((camera.position.x-axis.from.x)*ax+(camera.position.y-axis.from.y)*ay)/(axisLength*axisLength);
  if(Math.abs(cosine)<Math.SQRT1_2)return {orientation:null,reason:'oblique_heading'};
  if(Math.abs(along-.5)<=1e-6)return {orientation:null,reason:'axis_midpoint'};
  if(cosine>=Math.SQRT1_2&&along<.5)return {orientation:'forward',reason:'axis_heading'};
  if(cosine<=-Math.SQRT1_2&&along>.5)return {orientation:'reverse',reason:'axis_heading'};
  return {orientation:null,reason:'position_heading_disagree'};
}
