import {DIRECTOR_PLAN_BYTES,DirectorPlanSchema,type DirectorPlan} from '@camery/ir/director-plan';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {snapshotJson} from '@camery/methods/json';

export const directorStatementFields=[
  {key:'purpose',label:'本场目的'},
  {key:'emotion',label:'情绪与变化'},
  {key:'visualMotifs',label:'视觉母题'},
  {key:'audienceKnowledge',label:'观众应知道的信息'},
  {key:'withheldKnowledge',label:'暂时保留的信息'},
  {key:'notes',label:'补充说明'},
] as const;
export interface DirectorReviewInput{id:string;kind:'add'|'replace'|'remove';before:unknown;after:unknown}
export interface DirectorReview{
  before:DirectorPlan|null;after:DirectorPlan|null;
  changedFields:Array<typeof directorStatementFields[number]['key']>;
  basisChanged:boolean;
  sourceChanges:Array<{id:string;before:number|null;after:number|null}>;
}

/** Presentation of complete original sides only; this does not grant a decision capability. */
export function captureDirectorReview(input:DirectorReviewInput):DirectorReview|null{
  try{
    const values=snapshotJson({before:input.before,after:input.after},DIRECTOR_PLAN_BYTES*2+32,65536);
    const before=values.before===null?null:DirectorPlanSchema.parse(values.before),after=values.after===null?null:DirectorPlanSchema.parse(values.after);
    if(input.kind==='add'?before!==null||after===null:input.kind==='remove'?before===null||after!==null:before===null||after===null)return null;
    if([before,after].some(plan=>plan!==null&&plan.id!==input.id))return null;
    if(before&&after&&(before.basedOn.projectId!==after.basedOn.projectId||before.basedOn.packageId!==after.basedOn.packageId||before.basedOn.scene.id!==after.basedOn.scene.id))return null;
    const left=new Map(before?.basedOn.readSet.map(pin=>[pin.id,pin.version])??[]),right=new Map(after?.basedOn.readSet.map(pin=>[pin.id,pin.version])??[]);
    return {before,after,
      changedFields:directorStatementFields.filter(field=>!jsonEqual(before?.statement[field.key],after?.statement[field.key])).map(field=>field.key),
      basisChanged:!jsonEqual(before?.basedOn,after?.basedOn),
      sourceChanges:[...new Set([...left.keys(),...right.keys()])].flatMap(id=>left.get(id)===right.get(id)?[]:[{id,before:left.get(id)??null,after:right.get(id)??null}]),
    };
  }catch{return null;}
}
