import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';

const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const WorkbenchAgentTaskIdSchema=z.string().min(1).max(200).refine(value=>value.trim()===value&&!/[\p{Cc}]/u.test(value));
export const CandidateAuthorKindSchema=z.enum(['user','agent_run','system']);
/** Immutable proposal provenance; it does not represent a human decision or an execution capability. */
export const WorkbenchAgentOriginSchema=z.strictObject({version:z.literal(1),taskId:WorkbenchAgentTaskIdSchema,agentRunKey:Key,grantDigest:Hash,previewDigest:Hash,toolRequestDigest:Hash});
export type WorkbenchAgentOrigin=z.infer<typeof WorkbenchAgentOriginSchema>;
export const WorkbenchAgentHeaderSchema=z.strictObject({candidateId:StableId,authorId:StableId,authorKey:Key,authorKind:z.literal('agent_run'),workbenchAgent:WorkbenchAgentOriginSchema})
  .refine(value=>value.authorKey===value.workbenchAgent.agentRunKey);
export type WorkbenchAgentHeader=z.infer<typeof WorkbenchAgentHeaderSchema>;
export function candidateAgentProvenanceMatches(value:{managed:boolean;source:{kind:string};authorKey:string|null;authorKind?:z.infer<typeof CandidateAuthorKindSchema>|undefined;workbenchAgent?:WorkbenchAgentOrigin|undefined}){
  return !value.workbenchAgent||value.managed&&value.source.kind==='manual'&&value.authorKind==='agent_run'&&value.workbenchAgent.agentRunKey===value.authorKey;
}
