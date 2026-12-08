import {BlockingPlanSchema,BLOCKING_PLAN_BYTES,type BlockingLayout,type BlockingPlan} from '@camery/ir/blocking-plan';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';

export interface BlockingReviewInput{id:string;kind:'add'|'replace'|'remove';before:unknown;after:unknown}
type Performer=BlockingLayout['performers'][number];
type Camera=BlockingLayout['cameras'][number];
interface EntityRow<T>{id:string;label:string;before:T|null;after:T|null;change:'add'|'remove'|'changed'|'same';fields:string[]}
export type BlockingEntityReview=({kind:'performer'}&EntityRow<Performer>)|({kind:'camera'}&EntityRow<Camera>);
export interface BlockingReview{
  before:BlockingPlan|null;after:BlockingPlan|null;floorChanged:boolean;axisChanged:boolean;basisChanged:boolean;
  entities:BlockingEntityReview[];sourceChanges:Array<{id:string;before:number|null;after:number|null}>;
  diagram:{scale:number;x:number;y:number};
}
function rows<T>(before:readonly T[],after:readonly T[],id:(row:T)=>string,prefix:string,fields:Array<{name:string;value:(row:T)=>unknown}>):EntityRow<T>[]{
  const left=new Map(before.map(row=>[id(row),row])),right=new Map(after.map(row=>[id(row),row]));
  return [...new Set([...left.keys(),...right.keys()])].map((key,index):EntityRow<T>=>{
    const a=left.get(key)??null,b=right.get(key)??null;
    return {id:key,label:prefix+(index+1),before:a,after:b,change:a===null?'add':b===null?'remove':jsonEqual(a,b)?'same':'changed',fields:fields.filter(field=>!jsonEqual(a===null?null:field.value(a),b===null?null:field.value(b))).map(field=>field.name)};
  });
}

/** Compare the complete original sides. No source refresh, geometric repair, or decision authority is inferred. */
export function captureBlockingReview(input:BlockingReviewInput):BlockingReview|null{
  try{
    const values=snapshotJson({before:input.before,after:input.after},BLOCKING_PLAN_BYTES*2+32,65536);
    const before=values.before===null?null:BlockingPlanSchema.parse(snapshotJson(values.before,BLOCKING_PLAN_BYTES,65536)),after=values.after===null?null:BlockingPlanSchema.parse(snapshotJson(values.after,BLOCKING_PLAN_BYTES,65536));
    if(input.kind==='add'?before!==null||after===null:input.kind==='remove'?before===null||after!==null:before===null||after===null)return null;
    if([before,after].some(plan=>plan!==null&&plan.id!==input.id))return null;
    if(before&&after&&(before.basedOn.projectId!==after.basedOn.projectId||before.basedOn.packageId!==after.basedOn.packageId||before.basedOn.scene.id!==after.basedOn.scene.id))return null;
    const performers=rows<Performer>(before?.layout.performers??[],after?.layout.performers??[],row=>row.character.id,'P',[
      {name:'角色版本',value:row=>row.character},{name:'位置',value:row=>row.position},{name:'朝向',value:row=>row.headingDegrees},
    ]).map(row=>({kind:'performer' as const,...row}));
    const cameras=rows<Camera>(before?.layout.cameras??[],after?.layout.cameras??[],row=>row.id,'C',[
      {name:'名称',value:row=>row.label},{name:'位置',value:row=>row.position},{name:'注视点',value:row=>row.lookAt},{name:'取景意图',value:row=>row.coverage},
    ]).map(row=>({kind:'camera' as const,...row}));
    const left=new Map(before?.basedOn.readSet.map(pin=>[pin.id,pin.version])??[]),right=new Map(after?.basedOn.readSet.map(pin=>[pin.id,pin.version])??[]);
    // One shared metre-to-diagram transform keeps a floor resize visible instead of fitting each side independently.
    const width=Math.max(before?.layout.floor.widthM??0,after?.layout.floor.widthM??0,.001),depth=Math.max(before?.layout.floor.depthM??0,after?.layout.floor.depthM??0,.001),scale=Math.min(552/width,352/depth);
    return {before,after,floorChanged:!jsonEqual(before?.layout.floor,after?.layout.floor),axisChanged:!jsonEqual(before?.layout.axis,after?.layout.axis),basisChanged:!jsonEqual(before?.basedOn,after?.basedOn),entities:[...performers,...cameras],
      sourceChanges:[...new Set([...left.keys(),...right.keys()])].flatMap(id=>left.get(id)===right.get(id)?[]:[{id,before:left.get(id)??null,after:right.get(id)??null}]),diagram:{scale,x:(600-width*scale)/2,y:(400-depth*scale)/2}};
  }catch{return null;}
}
