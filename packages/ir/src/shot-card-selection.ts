import {z} from 'zod';
import {ShotCardSchema,ShotCardPackPinSchema} from './shot-cards.js';

export const ShotCardSelectionSchema=z.strictObject({pack:ShotCardPackPinSchema,card:ShotCardSchema,reason:z.string().min(1).max(2000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'))});
export type ShotCardSelection=z.infer<typeof ShotCardSelectionSchema>;
export const shotCardIdentity=(value:Pick<ShotCardSelection,'pack'|'card'>)=>value.pack.id+'/'+value.card.id;
export const shotCardSourceKey=(value:Pick<ShotCardSelection,'pack'|'card'>)=>JSON.stringify([value.pack.id,value.pack.version,value.pack.digest,value.card.id]);
export const shotCardReference=(value:Pick<ShotCardSelection,'pack'|'card'>)=>`${value.pack.id}@${value.pack.version}/${value.card.id}#${value.pack.digest}`;
export const ShotCardSelectionsSchema=z.array(ShotCardSelectionSchema).max(16).refine(values=>new Set(values.map(shotCardIdentity)).size===values.length,{message:'One explicitly selected version per card identity'});
/** Replace only owned card references; preserve unrelated legacy method strings and every other Shot field. */
export function shotCardSelectionFields(shot:{method_card_refs?:string[]|undefined;method_card_selections?:ShotCardSelection[]|undefined},input:unknown){
  const selections=ShotCardSelectionsSchema.parse(input),owned=new Set((shot.method_card_selections??[]).map(shotCardReference)),next=new Set(selections.map(shotCardReference));
  return {method_card_refs:[...(shot.method_card_refs??[]).filter(ref=>!owned.has(ref)&&!next.has(ref)),...selections.map(shotCardReference)],method_card_selections:selections};
}
