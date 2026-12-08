import {z} from 'zod';
import {StableId} from '@camery/ir';
import {StoryboardWorkbenchQuerySchema} from '@camery/ir/storyboard-workbench';
import {ShotRevisionEditSchema} from '@camery/ir/shot-revision';
import {WorkbenchAgentTaskIdSchema} from '@camery/ir/workbench-agent-provenance';
export {WorkbenchAgentOriginSchema} from '@camery/ir/workbench-agent-provenance';

export const WORKBENCH_AGENT_BYTES=65_536,WORKBENCH_AGENT_SHOTS=8;
const Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Task=WorkbenchAgentTaskIdSchema;
export const WorkbenchAgentGrantSchema=z.strictObject({tenantId:Key,projectId:Key,subjectId:Key,taskId:Task,agentRunKey:Key,query:StoryboardWorkbenchQuerySchema,projectionDigest:Hash,shots:z.array(ShotRevisionEditSchema.shape.shot).min(1).max(WORKBENCH_AGENT_SHOTS)})
  .refine(value=>new Set(value.shots.map(row=>row.id)).size===value.shots.length);
export type WorkbenchAgentGrant=z.infer<typeof WorkbenchAgentGrantSchema>;
export const WorkbenchAgentEditsSchema=z.strictObject({edits:z.array(ShotRevisionEditSchema).min(1).max(WORKBENCH_AGENT_SHOTS)}).refine(value=>new Set(value.edits.map(row=>row.shot.id)).size===value.edits.length);
export const WorkbenchAgentSubmitSchema=WorkbenchAgentEditsSchema.safeExtend({previewDigest:Hash});
export const WorkbenchAgentInspectSchema=z.strictObject({candidateId:StableId.optional()});
export const WorkbenchAgentEnvelopeSchema=z.strictObject({payload:z.string().max(WORKBENCH_AGENT_BYTES),targetIds:z.array(StableId).min(1).max(WORKBENCH_AGENT_SHOTS)});
