import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const WorkbenchCompensationOriginSchema=z.strictObject({kind:z.literal('compensation'),version:z.literal(1),originalChangeId:StableId,planDigest:Hash,itemIds:z.array(Key).min(1).max(1024).refine(value=>new Set(value).size===value.length)});
export const WorkbenchCompensationDraftHintSchema=WorkbenchCompensationOriginSchema.pick({kind:true,originalChangeId:true});
export type WorkbenchCompensationOrigin=z.infer<typeof WorkbenchCompensationOriginSchema>;
export function compensationProvenanceMatches(value:{compensation?:WorkbenchCompensationOrigin|undefined;managed:boolean;source:{kind:string};authorKind?:string|undefined;authorKey:string|null}){
  return !value.compensation||value.managed&&value.source.kind==='manual'&&value.authorKind==='user'&&value.authorKey!==null;
}
