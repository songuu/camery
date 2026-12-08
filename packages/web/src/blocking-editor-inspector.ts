import {z} from 'zod';
import {BlockingPlanSchema,BlockingPointSchema,type BlockingLayout} from '@camery/ir/blocking-plan';

export const BlockingHandleSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.enum(['axis_from','axis_to'])}),
  z.strictObject({kind:z.enum(['performer','camera','aim']),id:BlockingPlanSchema.shape.id}),
]);
export type BlockingHandle=z.infer<typeof BlockingHandleSchema>;
export const BlockingInspectorDraftSchema=z.strictObject({target:BlockingHandleSchema,base:BlockingPointSchema,x:z.string().max(256),y:z.string().max(256)});
export type BlockingInspectorDraft=z.infer<typeof BlockingInspectorDraftSchema>;
export function blockingHandleKey(handle:BlockingHandle){return JSON.stringify([handle.kind,'id' in handle?handle.id:null]);}
export function blockingPoint(handle:BlockingHandle,layout:BlockingLayout|null):{x:number;y:number}|undefined{
  if(!layout)return undefined;
  if(handle.kind==='axis_from')return layout.axis.from;if(handle.kind==='axis_to')return layout.axis.to;
  if(handle.kind==='performer')return layout.performers.find(row=>row.character.id===handle.id)?.position;
  if(handle.kind==='camera'||handle.kind==='aim'){const camera=layout.cameras.find(row=>row.id===handle.id);return handle.kind==='camera'?camera?.position:camera?.lookAt;}
  return undefined;
}
export function blockingInspectorDirty(value:BlockingInspectorDraft|null){return value!==null&&(value.x!==String(value.base.x)||value.y!==String(value.base.y));}
export function currentBlockingInspector(target:BlockingHandle,layout:BlockingLayout|null):BlockingInspectorDraft|null{
  const point=blockingPoint(target,layout);return point?{target,base:{...point},x:String(point.x),y:String(point.y)}:null;
}
/** Dragging or undo may refresh untouched fields; unfinished numeric input remains attached to its original point. */
export function syncBlockingInspector(value:BlockingInspectorDraft|null,layout:BlockingLayout|null):BlockingInspectorDraft|null{
  if(!value||blockingInspectorDirty(value))return value;const point=blockingPoint(value.target,layout);
  return !point||point.x===value.base.x&&point.y===value.base.y?value:currentBlockingInspector(value.target,layout);
}
export class BlockingCoordinateError extends Error{constructor(readonly code:'missing_target'|'incomplete'|'outside_floor'){super('Local blocking coordinate '+code);}}
export function parseBlockingCoordinates(value:BlockingInspectorDraft,layout:BlockingLayout|null):{x:number;y:number}{
  if(!layout||!blockingPoint(value.target,layout))throw new BlockingCoordinateError('missing_target');
  const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  if(!decimal.test(value.x.trim())||!decimal.test(value.y.trim()))throw new BlockingCoordinateError('incomplete');
  const x=Number(value.x),y=Number(value.y);if(!Number.isFinite(x)||!Number.isFinite(y))throw new BlockingCoordinateError('incomplete');
  if(x<0||y<0||x>layout.floor.widthM||y>layout.floor.depthM)throw new BlockingCoordinateError('outside_floor');return {x,y};
}
